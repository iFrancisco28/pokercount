using System.Security.Claims;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.Extensions.Options;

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
}

public static class AuthSetup
{
    public const string DevScheme = "Dev";

    public static IServiceCollection AddAppAuth(this IServiceCollection services, IConfiguration config, IHostEnvironment env)
    {
        var options = config.GetSection("Auth").Get<AuthOptions>() ?? new AuthOptions();
        if (options.DevMode && env.IsProduction())
            throw new InvalidOperationException("Auth:DevMode no se puede activar en producción.");

        services.AddHttpContextAccessor();
        services.AddScoped<ICurrentUser, HttpCurrentUser>();

        var auth = services.AddAuthentication(options.DevMode ? DevScheme : JwtBearerDefaults.AuthenticationScheme);
        if (options.DevMode)
            auth.AddScheme<AuthenticationSchemeOptions, DevAuthHandler>(DevScheme, null);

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
            .AddDefaultPolicy("user", p => p.RequireAuthenticatedUser().RequireAssertion(c =>
                c.User.FindFirstValue("email") is not null
                && c.User.FindFirstValue("email_verified") is null or "true" or "True"));
        return services;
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
