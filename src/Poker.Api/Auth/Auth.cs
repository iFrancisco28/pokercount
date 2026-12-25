using System.Security.Claims;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Poker.Api.Data;

namespace Poker.Api.Auth;

public interface ICurrentUser
{
    /// <summary>Correo de la cuenta de Google, en minúsculas; null si no hay sesión (p. ej. el servicio en segundo plano).</summary>
    string? Email { get; }
}

public class HttpCurrentUser(IHttpContextAccessor accessor) : ICurrentUser
{
    public string? Email
    {
        get
        {
            var user = accessor.HttpContext?.User;
            var email = user?.FindFirstValue(ClaimTypes.Email) ?? user?.FindFirstValue("email");
            return email?.Trim().ToLowerInvariant();
        }
    }
}

public class AuthOptions
{
    /// <summary>ID de cliente OAuth de Google (tipo "Aplicación web").</summary>
    public string? GoogleClientId { get; set; }
    /// <summary>Solo para desarrollo y tests: acepta la cabecera X-Dev-User con un correo. Nunca en producción.</summary>
    public bool DevMode { get; set; }
    /// <summary>Quien puede cambiarlo todo en sus grupos (Auth__AdminEmail). Vacío: nadie.</summary>
    public string? AdminEmail { get; set; }
}

public static class AuthSetup
{
    public const string DevScheme = "Dev";
    /// <summary>Elige cookie de sesión o, si la petición trae "Authorization: Bearer", el token de Google.</summary>
    private const string SessionScheme = "Session";
    /// <summary>Solo para iniciar sesión: exige un token de Google válido con el correo verificado.</summary>
    public const string GooglePolicy = "google";
    public const string SessionIdClaim = "sid";
    /// <summary>La sesión dura esto desde el último uso (se renueva sola).</summary>
    public static readonly TimeSpan SessionLength = TimeSpan.FromDays(90);

    public static IServiceCollection AddAppAuth(this IServiceCollection services, IConfiguration config, IHostEnvironment env)
    {
        var options = config.GetSection("Auth").Get<AuthOptions>() ?? new AuthOptions();
        if (options.DevMode && env.IsProduction())
            throw new InvalidOperationException("Auth:DevMode no se puede activar en producción.");

        services.AddSingleton(options);
        services.AddHttpContextAccessor();
        services.AddScoped<ICurrentUser, HttpCurrentUser>();

        var auth = services.AddAuthentication(options.DevMode ? DevScheme : SessionScheme);
        if (options.DevMode)
            auth.AddScheme<AuthenticationSchemeOptions, DevAuthHandler>(DevScheme, null);

        // El token de Google solo dura 1 hora y no se puede renovar con el móvil bloqueado, así que solo sirve para entrar:
        // después manda la sesión propia, en una cookie que el JavaScript no puede leer.
        auth.AddPolicyScheme(SessionScheme, null, o => o.ForwardDefaultSelector = ctx =>
            ctx.Request.Headers.Authorization.ToString().StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase)
                ? JwtBearerDefaults.AuthenticationScheme
                : CookieAuthenticationDefaults.AuthenticationScheme);
        auth.AddCookie(o =>
        {
            // Con "__Host-" el navegador solo la acepta por HTTPS y de esta misma web, sin que otra pueda colar la suya.
            o.Cookie.Name = env.IsProduction() ? "__Host-pokercount.session" : "pokercount.session";
            o.Cookie.Path = "/";
            o.Cookie.HttpOnly = true;
            o.Cookie.SameSite = SameSiteMode.Lax; // otra web no puede hacer cambios con tu sesión
            o.Cookie.SecurePolicy = env.IsProduction() ? CookieSecurePolicy.Always : CookieSecurePolicy.SameAsRequest;
            o.ExpireTimeSpan = SessionLength;
            o.SlidingExpiration = true;
            o.Events.OnValidatePrincipal = CheckSession;
            // Es una API: sin sesión se responde 401/403, no se redirige a una página de login.
            o.Events.OnRedirectToLogin = ctx => { ctx.Response.StatusCode = StatusCodes.Status401Unauthorized; return Task.CompletedTask; };
            o.Events.OnRedirectToAccessDenied = ctx => { ctx.Response.StatusCode = StatusCodes.Status403Forbidden; return Task.CompletedTask; };
        });
        // Las claves que cifran la cookie van en la base de datos: un reinicio del servidor no cierra la sesión a nadie.
        services.AddDataProtection().SetApplicationName("PokerCount").PersistKeysToDbContext<AppDbContext>();
        // Por defecto las lee antes de arrancar, y la portada esperaría a la base de datos: las carga DatabaseSetup.
        foreach (var s in services.Where(s => s.ImplementationType?.Name == "DataProtectionHostedService").ToList()) services.Remove(s);

        // Tokens de identidad de Google: se validan con las claves públicas de Google.
        auth.AddJwtBearer(o =>
        {
            o.Authority = "https://accounts.google.com";
            o.MapInboundClaims = false;
            o.TokenValidationParameters.ValidIssuers = ["https://accounts.google.com", "accounts.google.com"];
            o.TokenValidationParameters.ValidAudience = options.GoogleClientId ?? "sin-configurar";
        });

        services.AddAuthorizationBuilder()
            .SetFallbackPolicy(null)
            .AddPolicy(GooglePolicy, p => p.AddAuthenticationSchemes(JwtBearerDefaults.AuthenticationScheme)
                .RequireAuthenticatedUser().RequireAssertion(c =>
                    c.User.FindFirstValue("email") is not null
                    && c.User.FindFirstValue("email_verified") is "true" or "True"))
            .AddDefaultPolicy("user", p => p.RequireAuthenticatedUser().RequireAssertion(c =>
                c.User.FindFirstValue("email") is not null
                && c.User.FindFirstValue("email_verified") is null or "true" or "True"));
        return services;
    }

    /// <summary>La cookie está bien firmada; falta ver que la sesión siga abierta. Los archivos de la web no lo necesitan.</summary>
    private static async Task CheckSession(CookieValidatePrincipalContext ctx)
    {
        if (!ctx.Request.Path.StartsWithSegments("/api")) return;
        var db = ctx.HttpContext.RequestServices.GetRequiredService<AppDbContext>();
        var now = ctx.HttpContext.RequestServices.GetRequiredService<TimeProvider>().GetUtcNow();
        var email = ctx.Principal?.FindFirstValue("email");
        var session = Guid.TryParse(ctx.Principal?.FindFirstValue(SessionIdClaim), out var id)
            ? await db.Sessions.AsNoTracking().FirstOrDefaultAsync(s => s.Id == id && s.AccountEmail == email, ctx.HttpContext.RequestAborted)
            : null;
        if (session is null || session.LastUsedAt < now - SessionLength)
        {
            ctx.RejectPrincipal();
            return;
        }
        if (session.LastUsedAt < now.AddDays(-1))
            await db.Sessions.Where(s => s.Id == id).ExecuteUpdateAsync(s => s.SetProperty(x => x.LastUsedAt, now));
    }
}

public class DevAuthHandler(IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory logger, UrlEncoder encoder)
    : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
    protected override Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        var email = Request.Headers["X-Dev-User"].FirstOrDefault()
                    ?? (Request.Query.TryGetValue("devUser", out var q) ? q.FirstOrDefault() : null);
        if (string.IsNullOrWhiteSpace(email)) return Task.FromResult(AuthenticateResult.NoResult());
        var identity = new ClaimsIdentity([new Claim("email", email.Trim().ToLowerInvariant()), new Claim("name", email)], AuthSetup.DevScheme);
        return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), AuthSetup.DevScheme)));
    }
}
