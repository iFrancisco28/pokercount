using System.Net;
using System.Text.Json;
using Poker.Api.Domain;
using WebPush;

namespace Poker.Api.Timer;

public record PushMessage(string Title, string Body, string Url, string Tag);

public interface IPushSender
{
    bool Enabled { get; }
    string? PublicKey { get; }
    /// <summary>Devuelve false si la suscripción ya no vale y hay que olvidarla.</summary>
    Task<bool> Send(Device device, PushMessage message, CancellationToken ct);
}

public class PushOptions
{
    /// <summary>Claves VAPID. Se generan con: dotnet run -- --generate-vapid</summary>
    public string? PublicKey { get; set; }
    public string? PrivateKey { get; set; }
    /// <summary>Contacto para los servicios de push, p. ej. "mailto:tu@correo" o la URL de la app.</summary>
    public string Subject { get; set; } = "https://localhost";
}

/// <summary>Web Push estándar con claves VAPID, sin servicio externo de pago.</summary>
public class WebPushSender(PushOptions options, ILogger<WebPushSender> log) : IPushSender
{
    private readonly WebPushClient _client = new();

    public bool Enabled => !string.IsNullOrEmpty(options.PublicKey) && !string.IsNullOrEmpty(options.PrivateKey);
    public string? PublicKey => Enabled ? options.PublicKey : null;

    public async Task<bool> Send(Device device, PushMessage message, CancellationToken ct)
    {
        if (!Enabled || device.PushEndpoint is null || device.PushP256dh is null || device.PushAuth is null) return true;
        // Formato que entiende el service worker de Angular (SwPush): { notification: { ... } }
        var payload = JsonSerializer.Serialize(new
        {
            notification = new
            {
                title = message.Title,
                body = message.Body,
                tag = message.Tag,
                renotify = true,
                icon = "icons/icon-192x192.png",
                data = new { onActionClick = new { @default = new { operation = "navigateLastFocusedOrOpen", url = message.Url } } },
            },
        });
        try
        {
            await _client.SendNotificationAsync(
                new PushSubscription(device.PushEndpoint, device.PushP256dh, device.PushAuth), payload,
                new Dictionary<string, object>
                {
                    ["vapidDetails"] = new VapidDetails(options.Subject, options.PublicKey, options.PrivateKey),
                    ["TTL"] = 120,
                    ["headers"] = new Dictionary<string, object> { ["Urgency"] = "high" },
                }, ct);
            return true;
        }
        catch (WebPushException ex) when (ex.StatusCode is HttpStatusCode.Gone or HttpStatusCode.NotFound)
        {
            return false;
        }
        catch (Exception ex)
        {
            log.LogWarning(ex, "No se pudo enviar el aviso push");
            return true;
        }
    }
}
