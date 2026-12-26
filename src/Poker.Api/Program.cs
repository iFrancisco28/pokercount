using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.EntityFrameworkCore;
using Poker.Api;
using Poker.Api.Api;
using Poker.Api.Auth;
using Poker.Api.Data;
using Poker.Api.Domain;
using Poker.Api.Timer;

if (args.Contains("--generate-vapid"))
{
    var keys = WebPushSender.GenerateKeys();
    Console.WriteLine($"Push__PublicKey={keys.PublicKey}");
    Console.WriteLine($"Push__PrivateKey={keys.PrivateKey}");
    return;
}

var builder = WebApplication.CreateBuilder(args);
var services = builder.Services;
var config = builder.Configuration;

services.Configure<JsonOptions>(o => o.SerializerOptions.Converters.Add(new JsonStringEnumConverter()));
services.AddSingleton(TimeProvider.System);
services.AddAppAuth(config, builder.Environment);

services.AddScoped<AuditInterceptor>();
services.AddDbContext<AppDbContext>((sp, o) => o
    .UseNpgsql(config.GetConnectionString("Db") ?? throw new InvalidOperationException("Falta ConnectionStrings:Db"),
        npg => npg.EnableRetryOnFailure(3))
    .AddInterceptors(sp.GetRequiredService<AuditInterceptor>()));

services.AddSingleton<DatabaseSetup>();
services.AddScoped<Access>();
services.AddScoped<GameService>();
services.AddScoped<ChangeNotifier>();
services.AddHttpClient();
services.AddSingleton<ExchangeRates>();
services.AddSingleton<TimerSignal>();
services.AddSingleton<KeepAwake>();
services.AddSingleton(config.GetSection("Push").Get<PushOptions>() ?? new PushOptions());
services.AddSingleton<IPushSender>(sp => new WebPushSender(sp.GetRequiredService<PushOptions>(), sp.GetRequiredService<ILogger<WebPushSender>>()));
if (config.GetValue("Timer:Enabled", true)) services.AddHostedService<TimerScheduler>();

services.AddEndpointsApiExplorer();
if (builder.Environment.IsDevelopment()) services.AddOpenApiDocument(o =>
{
    o.Title = "PokerCount API";
    o.DocumentName = "v1";
    // Los enums viajan como texto ("Debt", "Cash"...), igual que en la API.
    if (o.SchemaSettings is NJsonSchema.Generation.SystemTextJsonSchemaGeneratorSettings s)
        s.SerializerOptions = new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web)
        {
            Converters = { new JsonStringEnumConverter() },
        };
});
services.AddProblemDetails();
services.AddRequestLimits(config);
// Aquí solo viaja JSON pequeño. En Azure Windows atiende IIS y no Kestrel: el tope va en los dos.
const int maxBody = 128 * 1024;
builder.WebHost.ConfigureKestrel(o => o.Limits.MaxRequestBodySize = maxBody);
services.Configure<IISServerOptions>(o => o.MaxRequestBodySize = maxBody);

var app = builder.Build();

// Errores de dominio → 400 con un mensaje legible; no encontrado → 404; sin permiso → 403.
app.UseExceptionHandler(new ExceptionHandlerOptions
{
    // En el registro solo quedan los fallos de verdad, no un "el importe debe ser mayor que 0".
    SuppressDiagnosticsCallback = c => c.Exception is DomainException or NotFoundException or ForbiddenException or ConflictException or BadHttpRequestException,
    ExceptionHandler = async ctx =>
{
    var ex = ctx.Features.Get<IExceptionHandlerFeature>()?.Error;
    var (status, title) = ex switch
    {
        DomainException d => (400, d.Message),
        NotFoundException n => (404, n.Message),
        ForbiddenException f => (403, f.Message),
        BadHttpRequestException b => (400, "Petición no válida."),
        ConflictException c => (409, c.Message),
        _ when ConcurrencyRetryFilter.IsConflict(ex) => (409, "Otra persona ha cambiado esto a la vez. Prueba otra vez."),
        _ => (500, "Error inesperado."),
    };
    ctx.Response.StatusCode = status;
    await Results.Problem(title: title, statusCode: status).ExecuteAsync(ctx);
}});

app.Lifetime.ApplicationStarted.Register(() => _ = app.Services.GetRequiredService<DatabaseSetup>().Ready);

app.UseSecurityHeaders();
app.RejectOtherSites();
app.UseStaticFiles();
app.WaitForDatabase();
app.UseAuthentication();
app.UseRateLimiter();
app.UseAuthorization();

// La descripción de la API solo se publica en desarrollo; con ella se genera el cliente (scripts/gen-client.sh).
if (app.Environment.IsDevelopment())
{
    app.UseOpenApi();
    app.UseSwaggerUi();
}

app.MapGet("/api/health", () => Results.Ok(new { ok = true })).AllowAnonymous().ExcludeFromDescription();
var api = app.MapGroup("").AddEndpointFilter<ConcurrencyRetryFilter>();
api.MapGet("/api/config", (IConfiguration c) => new ClientConfigDto(c["Auth:GoogleClientId"], c.GetValue<bool>("Auth:DevMode")))
    .AllowAnonymous().WithName("GetClientConfig").WithTags("Config");
api.MapAuthEndpoints();
api.MapAccountEndpoints();
api.MapTricountEndpoints();
api.MapMovementEndpoints();
api.MapExpenseEndpoints();
api.MapProfileEndpoints();
api.MapGameEndpoints();
api.MapDeviceEndpoints();
api.MapNoticeEndpoints();

// La web de Angular vive en wwwroot, comprimida al publicar. Cualquier ruta que no sea de la API devuelve index.html.
app.MapStaticAssets();
app.MapFallbackToFile("index.html").AllowAnonymous();
// Con HttpContext a propósito: con una función sin parámetros, el generador de rutas pierde el "/api" y daría 404 en toda la web.
app.MapFallback("/api/{**path}", (HttpContext ctx) => { ctx.Response.StatusCode = StatusCodes.Status404NotFound; return Task.CompletedTask; }).AllowAnonymous();

app.Run();

public partial class Program;
