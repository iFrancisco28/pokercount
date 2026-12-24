using System.Globalization;
using System.Text.RegularExpressions;
using System.Threading.RateLimiting;
using Poker.Api.Auth;

namespace Poker.Api;

/// <summary>Protecciones de la web: cabeceras de seguridad, caché y límite de peticiones.</summary>
public static partial class WebProtection
{
    /// <summary>
    /// Qué puede cargar la página. Solo lo suyo y el botón de Google: aunque alguien colara código, el navegador no lo ejecutaría.
    /// Los estilos en línea hacen falta para Ionic y Angular.
    /// </summary>
    private const string ContentSecurityPolicy =
        "default-src 'self'; " +
        "script-src 'self' https://accounts.google.com/gsi/client; " +
        "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style; " +
        "img-src 'self' data: https://*.googleusercontent.com; " +
        "media-src 'self' blob:; font-src 'self' data:; " +
        "connect-src 'self' https://accounts.google.com/gsi/; frame-src https://accounts.google.com/gsi/; " +
        "worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

    public static IApplicationBuilder UseSecurityHeaders(this WebApplication app) => app.Use(async (ctx, next) =>
    {
        ctx.Response.OnStarting(() =>
        {
            var h = ctx.Response.Headers;
            h.XContentTypeOptions = "nosniff";
            h.XFrameOptions = "DENY";
            h["Referrer-Policy"] = "strict-origin-when-cross-origin"; // el enlace de invitación no se filtra a otras webs
            h["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(), payment=(), usb=()";
            h["Cross-Origin-Opener-Policy"] = "same-origin-allow-popups"; // la ventana de Google necesita hablar con la nuestra
            if (!ctx.Request.Path.StartsWithSegments("/swagger")) h.ContentSecurityPolicy = ContentSecurityPolicy;
            if (app.Environment.IsProduction()) h.StrictTransportSecurity = "max-age=31536000";
            // Los datos no se guardan en cachés; los archivos con hash en el nombre no cambian nunca.
            if (ctx.Request.Path.StartsWithSegments("/api")) h.CacheControl = "no-store";
            else if (ctx.Response.StatusCode is 200 or 304 && HashedFile().IsMatch(ctx.Request.Path)) h.CacheControl = "public, max-age=31536000, immutable";
            else if (string.IsNullOrEmpty(h.CacheControl)) h.CacheControl = "no-cache"; // la portada se comprueba siempre: así se ve la última versión
            return Task.CompletedTask;
        });
        await next();
    });

    /// <summary>
    /// Un cambio pedido desde otra web se rechaza. La cookie ya no viaja en ese caso (SameSite); esto es la segunda barrera.
    /// El navegador pone Sec-Fetch-Site y ninguna página puede falsearla.
    /// </summary>
    public static IApplicationBuilder RejectOtherSites(this WebApplication app) => app.Use(async (ctx, next) =>
    {
        var m = ctx.Request.Method;
        if (ctx.Request.Path.StartsWithSegments("/api") && !HttpMethods.IsGet(m) && !HttpMethods.IsHead(m) && !HttpMethods.IsOptions(m)
            && ctx.Request.Headers["Sec-Fetch-Site"].ToString() is ("cross-site" or "same-site"))
        {
            await Results.Problem(title: "Petición desde otra web.", statusCode: 403).ExecuteAsync(ctx);
            return;
        }
        await next();
    });

    [GeneratedRegex(@"-[A-Z0-9]{8}\.(js|css|woff2)$|/chunk-[\w-]{8}\.js$")]
    private static partial Regex HashedFile();

    /// <summary>Tope de peticiones por persona (o por IP si no ha entrado), para que nadie agote el servidor gratuito.</summary>
    public static IServiceCollection AddRequestLimits(this IServiceCollection services, IConfiguration config)
    {
        var perMinute = config.GetValue("Limits:RequestsPerMinute", 240);
        return services.AddRateLimiter(o =>
        {
            o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            o.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(ctx =>
            {
                if (!ctx.Request.Path.StartsWithSegments("/api")) return RateLimitPartition.GetNoLimiter("web");
                var email = ctx.RequestServices.GetRequiredService<ICurrentUser>().Email;
                return RateLimitPartition.GetTokenBucketLimiter(email is null ? $"ip:{ClientIp(ctx)}" : $"u:{email}", _ => new TokenBucketRateLimiterOptions
                {
                    TokenLimit = perMinute, TokensPerPeriod = Math.Max(1, perMinute / 6), ReplenishmentPeriod = TimeSpan.FromSeconds(10), QueueLimit = 0,
                });
            });
            o.OnRejected = async (ctx, ct) =>
            {
                if (ctx.Lease.TryGetMetadata(MetadataName.RetryAfter, out var after))
                    ctx.HttpContext.Response.Headers.RetryAfter = ((int)Math.Ceiling(after.TotalSeconds)).ToString(CultureInfo.InvariantCulture);
                await Results.Problem(title: "Demasiadas peticiones seguidas. Espera unos segundos.", statusCode: 429).ExecuteAsync(ctx.HttpContext);
            };
        });
    }

    /// <summary>En Azure la IP real es la última de X-Forwarded-For (la pone su entrada); las anteriores las puede inventar cualquiera.</summary>
    private static string ClientIp(HttpContext ctx)
    {
        var forwarded = Environment.GetEnvironmentVariable("WEBSITE_SITE_NAME") is null ? null
            : ctx.Request.Headers["X-Forwarded-For"].ToString().Split(',').LastOrDefault()?.Trim();
        return string.IsNullOrEmpty(forwarded) ? ctx.Connection.RemoteIpAddress?.ToString() ?? "?" : PortSuffix().Replace(forwarded, "");
    }

    [GeneratedRegex(@"(?<=^\d+\.\d+\.\d+\.\d+):\d+$")]
    private static partial Regex PortSuffix();
}
