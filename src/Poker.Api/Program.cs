using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.EntityFrameworkCore;
using Poker.Api.Api;
using Poker.Api.Auth;
using Poker.Api.Data;
using Poker.Api.Domain;
using Poker.Api.Timer;

if (args.Contains("--generate-vapid"))
{
    var keys = WebPush.VapidHelper.GenerateVapidKeys();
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

services.AddScoped<Access>();
services.AddScoped<GameService>();
services.AddSingleton<TimerSignal>();
services.AddSingleton(config.GetSection("Push").Get<PushOptions>() ?? new PushOptions());
services.AddSingleton<IPushSender, WebPushSender>();
if (config.GetValue("Timer:Enabled", true)) services.AddHostedService<TimerScheduler>();

services.AddEndpointsApiExplorer();
services.AddOpenApiDocument(o =>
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

var app = builder.Build();

// Errores de dominio → 400 con un mensaje legible; no encontrado → 404; sin permiso → 403.
app.UseExceptionHandler(e => e.Run(async ctx =>
{
    var ex = ctx.Features.Get<IExceptionHandlerFeature>()?.Error;
    var (status, title) = ex switch
    {
        DomainException d => (400, d.Message),
        NotFoundException n => (404, n.Message),
        ForbiddenException f => (403, f.Message),
        BadHttpRequestException b => (400, "Petición no válida."),
        DbUpdateConcurrencyException => (409, "Otra persona ha cambiado esto a la vez. Refresca."),
        _ => (500, "Error inesperado."),
    };
    ctx.Response.StatusCode = status;
    await Results.Problem(title: title, statusCode: status).ExecuteAsync(ctx);
}));

if (config.GetValue("Db:Migrate", true))
{
    using var scope = app.Services.CreateScope();
    await scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.MigrateAsync();
}

app.UseDefaultFiles();
app.UseStaticFiles();
app.UseAuthentication();
app.UseAuthorization();

if (app.Environment.IsDevelopment())
{
    app.UseOpenApi();
    app.UseSwaggerUi();
}
else
{
    app.UseOpenApi(); // la descripción se usa para generar el cliente con NSwag
}

app.MapGet("/api/health", () => Results.Ok(new { ok = true })).AllowAnonymous().ExcludeFromDescription();
app.MapGet("/api/config", (IConfiguration c) => new ClientConfigDto(c["Auth:GoogleClientId"], c.GetValue<bool>("Auth:DevMode")))
    .AllowAnonymous().WithName("GetClientConfig").WithTags("Config");
app.MapAuthEndpoints();
app.MapTricountEndpoints();
app.MapMovementEndpoints();
app.MapProfileEndpoints();
app.MapGameEndpoints();
app.MapDeviceEndpoints();

// La web de Angular vive en wwwroot: cualquier ruta que no sea de la API devuelve index.html.
app.MapFallbackToFile("index.html").AllowAnonymous();
app.MapFallback("/api/{**path}", () => Results.NotFound()).AllowAnonymous();

app.Run();

public partial class Program;
