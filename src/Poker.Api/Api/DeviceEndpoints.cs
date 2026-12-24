using Microsoft.EntityFrameworkCore;
using Poker.Api.Data;
using Poker.Api.Domain;
using Poker.Api.Timer;

namespace Poker.Api.Api;

/// <summary>Móviles: suscripción a avisos push, temporizador activo y aviso de vida cada 2 minutos.</summary>
public static class DeviceEndpoints
{
    public static void MapDeviceEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/push/key", (IPushSender push) => new PushKeyDto(push.PublicKey))
            .WithTags("Devices").WithName("GetPushKey").AllowAnonymous();

        var g = app.MapGroup("/api/devices").WithTags("Devices").RequireAuthorization();

        g.MapPost("/", async (RegisterDeviceRequest req, AppDbContext db, Access access) =>
        {
            var email = access.Email;
            Device? device = null;
            if (req.DeviceId is { } id) device = await db.Devices.FirstOrDefaultAsync(d => d.Id == id && d.AccountEmail == email);
            if (device is null && req.PushEndpoint is not null)
                device = await db.Devices.FirstOrDefaultAsync(d => d.PushEndpoint == req.PushEndpoint && d.AccountEmail == email);
            if (device is null)
            {
                device = new Device { AccountEmail = email };
                db.Devices.Add(device);
            }
            if (req.PushEndpoint is not null)
            {
                // Solo servicios de push conocidos: el servidor no debe hacer peticiones a direcciones arbitrarias.
                if (!Uri.TryCreate(req.PushEndpoint, UriKind.Absolute, out var uri) || uri.Scheme != "https" || !IsPushService(uri.Host)
                    || req.P256dh is not { Length: > 0 and < 200 } || req.Auth is not { Length: > 0 and < 100 })
                    throw new DomainException("Suscripción push no válida.");
                // La misma suscripción en otro registro (se borraron los datos del navegador, o entró otra cuenta en este móvil): fuera,
                // o los avisos llegarían repetidos.
                await db.Devices.Where(d => d.PushEndpoint == req.PushEndpoint && d.Id != device.Id)
                    .ExecuteUpdateAsync(s => s.SetProperty(d => d.PushEndpoint, (string?)null).SetProperty(d => d.PushP256dh, (string?)null)
                        .SetProperty(d => d.PushAuth, (string?)null).SetProperty(d => d.ActiveTimerGameId, (Guid?)null));
                device.PushEndpoint = req.PushEndpoint;
                device.PushP256dh = req.P256dh;
                device.PushAuth = req.Auth;
            }
            await db.SaveChangesAsync();
            return new DeviceDto(device.Id, device.PushEndpoint is not null, device.ActiveTimerGameId);
        }).WithName("RegisterDevice");

        g.MapPost("/timer/activate", async (TimerRequest req, Guid gameId, AppDbContext db, Access access, GameService games, TimerSignal signal) =>
        {
            var game = await access.Game(gameId);
            GameRules.EnsureOpen(game);
            var device = await Mine(db, access, req.DeviceId);
            device.ActiveTimerGameId = game.Id;
            device.LastHeartbeat = games.Now;
            // Solo se avisa de los niveles que empiecen a partir de ahora.
            var level = Clock.State(game, games.Now).LevelIndex;
            // (Si ya hay otro móvil esperando el aviso, se deja como está: lo mandará el programador.)
            await db.Games.Where(x => x.Id == game.Id && x.LastNotifiedLevel < level
                    && !db.Devices.Any(d => d.ActiveTimerGameId == x.Id && d.Id != device.Id))
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.LastNotifiedLevel, level));
            await db.SaveChangesAsync();
            signal.Wake();
            return await games.ToDto(game);
        }).WithName("ActivateTimer");

        g.MapPost("/timer/deactivate", async (TimerRequest req, AppDbContext db, Access access, TimerSignal signal) =>
        {
            var device = await Mine(db, access, req.DeviceId);
            device.ActiveTimerGameId = null;
            await db.SaveChangesAsync();
            signal.Wake();
            return new DeviceDto(device.Id, device.PushEndpoint is not null, null);
        }).WithName("DeactivateTimer");

        // Manda ahora mismo (o en unos segundos) las ciegas actuales a este móvil: sirve de primer aviso y para comprobar que llegan.
        g.MapPost("/test-push", async (TestPushRequest req, AppDbContext db, Access access, IPushSender push, TimeProvider time) =>
        {
            var device = await Mine(db, access, req.DeviceId);
            // Sin el token de la petición a propósito: al bloquear el móvil la conexión se puede cortar y el aviso tiene que salir igual.
            if (req.DelaySeconds > 0) await Task.Delay(TimeSpan.FromSeconds(Math.Min(req.DelaySeconds, 20)), time);
            var game = device.ActiveTimerGameId is { } id ? await db.Games.FirstOrDefaultAsync(x => x.Id == id && x.Status != GameStatus.Finished) : null;
            var message = game is null ? PushTexts.Test() : PushTexts.Level(game, Clock.State(game, time.GetUtcNow()).LevelIndex);
            var result = await push.Send(device, message, CancellationToken.None);
            if (result == PushResult.Gone)
            {
                device.ForgetPush();
                await db.SaveChangesAsync();
            }
            return new TestPushResult(result);
        }).WithName("TestPush");

        // Aviso de vida: mantiene el servidor despierto y, tras un reinicio, hace que el programador recalcule.
        g.MapPost("/heartbeat", async (TimerRequest req, AppDbContext db, Access access, GameService games, TimerSignal signal) =>
        {
            var device = await Mine(db, access, req.DeviceId);
            device.LastHeartbeat = games.Now;
            await db.SaveChangesAsync();
            signal.Wake();
            if (device.ActiveTimerGameId is not { } gid) return new HeartbeatResult(false, null);
            var game = await db.Games.FirstOrDefaultAsync(g => g.Id == gid);
            if (game is null || game.Status == GameStatus.Finished) return new HeartbeatResult(false, null);
            return new HeartbeatResult(true, GameService.ClockDto(game, games.Now));
        }).WithName("Heartbeat");
    }

    private static readonly string[] PushHosts =
    [
        "fcm.googleapis.com", "android.googleapis.com", "push.apple.com", "push.services.mozilla.com", "notify.windows.com",
    ];

    /// <summary>Chrome/Android (FCM), Safari/iPhone (Apple), Firefox (Mozilla) y Edge (Windows).</summary>
    internal static bool IsPushService(string host) =>
        PushHosts.Any(h => host.Equals(h, StringComparison.OrdinalIgnoreCase) || host.EndsWith("." + h, StringComparison.OrdinalIgnoreCase));

    private static async Task<Device> Mine(AppDbContext db, Access access, Guid deviceId)
    {
        var email = access.Email;
        return await db.Devices.FirstOrDefaultAsync(d => d.Id == deviceId && d.AccountEmail == email)
               ?? throw new NotFoundException("Este móvil no está registrado: recarga la app.");
    }
}
