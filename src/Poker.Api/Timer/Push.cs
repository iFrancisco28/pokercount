using System.Net;
using System.Security.Cryptography;
using System.Text.Json;
using Lib.Net.Http.WebPush;
using Lib.Net.Http.WebPush.Authentication;
using Microsoft.AspNetCore.WebUtilities;
using Poker.Api.Domain;

namespace Poker.Api.Timer;

/// <param name="Tag">Un aviso con la misma etiqueta sustituye al anterior: en la pantalla bloqueada solo queda el último.</param>
/// <param name="Urgent">Las ciegas llegan al momento y suenan cada vez. Lo demás puede esperar a que el móvil despierte, y repetir la etiqueta no vuelve a sonar.</param>
/// <param name="Ttl">Cuánto tiempo sigue teniendo sentido entregarlo si el móvil está sin cobertura.</param>
public record PushMessage(string Title, string Body, string Url, string Tag, TimeSpan Ttl, bool Urgent = true);

public enum PushResult
{
    /// <summary>El servicio de push (Google, Apple...) lo ha aceptado.</summary>
    Sent,
    /// <summary>Este móvil no ha dado permiso o no se ha llegado a suscribir.</summary>
    NoSubscription,
    /// <summary>La suscripción ya no vale: hay que olvidarla y pedir otra.</summary>
    Gone,
    Failed,
}

public interface IPushSender
{
    string? PublicKey { get; }
    Task<PushResult> Send(Device device, PushMessage message, CancellationToken ct);
}

public class PushOptions
{
    /// <summary>Claves VAPID. Se generan con: dotnet run -- --generate-vapid</summary>
    public string? PublicKey { get; set; }
    public string? PrivateKey { get; set; }
    /// <summary>Contacto para los servicios de push, p. ej. "mailto:tu@correo" o la URL de la app.</summary>
    public string Subject { get; set; } = "https://localhost";
}

/// <summary>Web Push estándar (RFC 8291, cifrado aes128gcm) con claves VAPID, sin servicio externo de pago.</summary>
public class WebPushSender : IPushSender
{
    private readonly PushOptions _options;
    private readonly ILogger<WebPushSender> _log;
    private readonly PushServiceClient _client;

    public string? PublicKey { get; }

    public WebPushSender(PushOptions options, ILogger<WebPushSender> log, HttpClient? http = null)
    {
        _options = options;
        _log = log;
        _client = new PushServiceClient(http ?? new HttpClient { Timeout = TimeSpan.FromSeconds(15) });
        if (!string.IsNullOrEmpty(options.PublicKey) && !string.IsNullOrEmpty(options.PrivateKey)) PublicKey = options.PublicKey;
    }

    public async Task<PushResult> Send(Device device, PushMessage message, CancellationToken ct)
    {
        if (PublicKey is null || device.PushEndpoint is null || device.PushP256dh is null || device.PushAuth is null) return PushResult.NoSubscription;
        // Formato que entiende el service worker de Angular: { notification: { ... } }
        var payload = JsonSerializer.Serialize(new
        {
            notification = new
            {
                title = message.Title,
                body = message.Body,
                tag = message.Tag,
                renotify = message.Urgent, // aunque sustituya al anterior, vuelve a avisar
                icon = "/icons/icon-192x192.png",
                badge = "/icons/badge-96x96.png", // el dibujito de la barra de estado de Android
                vibrate = new[] { 200, 100, 200 },
                data = new { onActionClick = new { @default = new { operation = "navigateLastFocusedOrOpen", url = message.Url } } },
            },
        });
        var subscription = new PushSubscription { Endpoint = device.PushEndpoint };
        subscription.SetKey(PushEncryptionKeyName.P256DH, device.PushP256dh);
        subscription.SetKey(PushEncryptionKeyName.Auth, device.PushAuth);
        var service = Uri.TryCreate(device.PushEndpoint, UriKind.Absolute, out var uri) ? uri.Host : "?";
        try
        {
            // Una firma por envío: se mandan varios a la vez y no conviene compartir el objeto que firma.
            using var vapid = new VapidAuthentication(_options.PublicKey, _options.PrivateKey) { Subject = _options.Subject };
            await _client.RequestPushMessageDeliveryAsync(subscription, new Lib.Net.Http.WebPush.PushMessage(payload)
            {
                TimeToLive = (int)message.Ttl.TotalSeconds,
                Urgency = message.Urgent ? PushMessageUrgency.High : PushMessageUrgency.Normal, // sin "High", Android lo retrasa con el móvil en reposo
            }, vapid, ct);
            _log.LogInformation("Aviso push aceptado por {Service}", service);
            return PushResult.Sent;
        }
        catch (PushServiceClientException ex) when (ex.StatusCode is HttpStatusCode.Gone or HttpStatusCode.NotFound)
        {
            _log.LogInformation("Suscripción push caducada en {Service}", service);
            return PushResult.Gone;
        }
        catch (PushServiceClientException ex)
        {
            _log.LogWarning("{Service} rechazó el aviso push: {Status} {Body}", service, (int)ex.StatusCode, ex.Body);
            return PushResult.Failed;
        }
        catch (Exception ex) when (!ct.IsCancellationRequested)
        {
            _log.LogWarning(ex, "No se pudo enviar el aviso push a {Service}", service);
            return PushResult.Failed;
        }
    }

    /// <summary>Par de claves VAPID (P-256) en el formato que usan los navegadores.</summary>
    public static (string PublicKey, string PrivateKey) GenerateKeys()
    {
        using var key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        var p = key.ExportParameters(true);
        return (WebEncoders.Base64UrlEncode([4, .. p.Q.X!, .. p.Q.Y!]), WebEncoders.Base64UrlEncode(p.D!));
    }
}

/// <summary>Los textos de los avisos, pensados para leerse de un vistazo con el móvil bloqueado: lo primero, las ciegas.</summary>
public static class PushTexts
{
    public static PushMessage Level(Game game, int index)
    {
        var level = game.Levels[index];
        var next = index + 1 < game.Levels.Count ? $" · Después: {Short(game.Levels[index + 1])}" : " · Último nivel";
        return new PushMessage(
            level.IsBreak ? $"Descanso de {level.Minutes} min" : $"Ciegas {Blinds(level)}",
            $"Nivel {index + 1} de {game.Levels.Count} · {level.Minutes} min{next}\n{game.Name}",
            $"/games/{game.Id}", $"level-{game.Id}", TimeSpan.FromMinutes(Math.Clamp(level.Minutes, 2, 60)));
    }

    public static PushMessage Test() =>
        new("Los avisos funcionan", "Así verás las ciegas nuevas sin desbloquear el móvil.", "/", "test", TimeSpan.FromMinutes(5));

    private static string Short(BlindLevel level) => level.IsBreak ? "descanso" : Blinds(level);
    private static string Blinds(BlindLevel level) => $"{level.Small}/{level.Big}" + (level.Ante > 0 ? $" · ante {level.Ante}" : "");
}
