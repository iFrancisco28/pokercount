using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.Logging.Abstractions;
using Poker.Api.Domain;
using Poker.Api.Timer;

namespace Poker.Tests.Domain;

/// <summary>El aviso con las ciegas: qué dice y que un móvil de verdad podría descifrarlo.</summary>
public class PushTests
{
    private static Game Game(params BlindLevel[] levels) => new() { Name = "Viernes", TricountId = Guid.NewGuid(), Levels = [.. levels], Chips = [], StartedAt = DateTimeOffset.UtcNow };
    private static BlindLevel L(int small, int big, int ante = 0) => new() { Small = small, Big = big, Ante = ante, Minutes = 20 };

    [Fact]
    public void Lo_primero_que_se_lee_son_las_ciegas_y_despues_lo_que_viene()
    {
        var game = Game(L(25, 50), L(50, 100, 10), L(0, 0), L(100, 200));
        var second = PushTexts.Level(game, 1);
        Assert.Equal("Ciegas 50/100 · ante 10", second.Title);
        Assert.Contains("Nivel 2 de 4 · 20 min · Después: descanso", second.Body);
        Assert.Equal("Descanso de 20 min", PushTexts.Level(game, 2).Title);
        Assert.Contains("Último nivel", PushTexts.Level(game, 3).Body);
    }

    [Fact]
    public async Task El_aviso_va_cifrado_con_el_estandar_actual_y_el_movil_lo_puede_leer()
    {
        using var phone = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
        var q = phone.ExportParameters(false).Q;
        byte[] phonePublic = [4, .. q.X!, .. q.Y!];
        var auth = RandomNumberGenerator.GetBytes(16);
        var http = new Capture(HttpStatusCode.Created);
        var (pub, priv) = WebPushSender.GenerateKeys();
        var sender = new WebPushSender(new PushOptions { PublicKey = pub, PrivateKey = priv, Subject = "https://ejemplo.test" }, NullLogger<WebPushSender>.Instance, new HttpClient(http));
        var device = new Device
        {
            AccountEmail = "a@test.local", PushEndpoint = "https://fcm.googleapis.com/fcm/send/abc",
            PushP256dh = WebEncoders.Base64UrlEncode(phonePublic), PushAuth = WebEncoders.Base64UrlEncode(auth),
        };

        Assert.Equal(PushResult.Sent, await sender.Send(device, PushTexts.Level(Game(L(25, 50), L(50, 100)), 1), CancellationToken.None));

        Assert.Equal("aes128gcm", http.Encoding);
        Assert.Equal("high", http.Headers["Urgency"]);
        Assert.Equal("1200", http.Headers["TTL"]); // sin cobertura, sirve mientras dure el nivel
        Assert.StartsWith("vapid t=", http.Headers["Authorization"]);
        using var json = JsonDocument.Parse(Decrypt(http.Body, phone, phonePublic, auth));
        var notification = json.RootElement.GetProperty("notification");
        Assert.Equal("Ciegas 50/100", notification.GetProperty("title").GetString());
        Assert.True(notification.GetProperty("renotify").GetBoolean());
    }

    [Theory]
    [InlineData(HttpStatusCode.Gone, PushResult.Gone)]
    [InlineData(HttpStatusCode.NotFound, PushResult.Gone)]
    [InlineData(HttpStatusCode.Forbidden, PushResult.Failed)]
    public async Task Si_el_servicio_lo_rechaza_se_sabe_por_que(HttpStatusCode status, PushResult expected)
    {
        using var phone = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
        var q = phone.ExportParameters(false).Q;
        var (pub, priv) = WebPushSender.GenerateKeys();
        var sender = new WebPushSender(new PushOptions { PublicKey = pub, PrivateKey = priv }, NullLogger<WebPushSender>.Instance, new HttpClient(new Capture(status)));
        var device = new Device
        {
            AccountEmail = "a@test.local", PushEndpoint = "https://web.push.apple.com/x",
            PushP256dh = WebEncoders.Base64UrlEncode([4, .. q.X!, .. q.Y!]), PushAuth = WebEncoders.Base64UrlEncode(new byte[16]),
        };
        Assert.Equal(expected, await sender.Send(device, PushTexts.Test(), CancellationToken.None));
    }

    /// <summary>Lo que hace el navegador al recibirlo (RFC 8291 y RFC 8188).</summary>
    private static string Decrypt(byte[] body, ECDiffieHellman phone, byte[] phonePublic, byte[] auth)
    {
        var salt = body[..16];
        var keyLength = body[20];
        var serverPublic = body[21..(21 + keyLength)];
        var cipher = body[(21 + keyLength)..];
        using var server = ECDiffieHellman.Create(new ECParameters
        {
            Curve = ECCurve.NamedCurves.nistP256, Q = new ECPoint { X = serverPublic[1..33], Y = serverPublic[33..65] },
        });
        var shared = phone.DeriveRawSecretAgreement(server.PublicKey);
        var ikm = HKDF.DeriveKey(HashAlgorithmName.SHA256, shared, 32, auth, [.. Encoding.ASCII.GetBytes("WebPush: info\0"), .. phonePublic, .. serverPublic]);
        var key = HKDF.DeriveKey(HashAlgorithmName.SHA256, ikm, 16, salt, Encoding.ASCII.GetBytes("Content-Encoding: aes128gcm\0"));
        var nonce = HKDF.DeriveKey(HashAlgorithmName.SHA256, ikm, 12, salt, Encoding.ASCII.GetBytes("Content-Encoding: nonce\0"));
        var plain = new byte[cipher.Length - 16];
        using var aes = new AesGcm(key, 16);
        aes.Decrypt(nonce, cipher[..^16], cipher[^16..], plain);
        return Encoding.UTF8.GetString(plain, 0, Array.FindLastIndex(plain, b => b != 0)); // el último byte no nulo (2) marca el final
    }

    private class Capture(HttpStatusCode status) : HttpMessageHandler
    {
        public Dictionary<string, string> Headers { get; } = [];
        public string? Encoding { get; private set; }
        public byte[] Body { get; private set; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            foreach (var h in request.Headers) Headers[h.Key] = string.Join(",", h.Value);
            Encoding = request.Content!.Headers.ContentEncoding.Single();
            Body = await request.Content.ReadAsByteArrayAsync(ct);
            return new HttpResponseMessage(status);
        }
    }
}
