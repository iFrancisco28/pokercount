using Microsoft.EntityFrameworkCore;
using Poker.Api.Api;
using Poker.Api.Data;
using Poker.Api.Domain;

namespace Poker.Api.Timer;

/// <summary>Despierta al programador cuando algo cambia (partida pausada, ciegas editadas, aviso de vida tras un reinicio...).</summary>
public class TimerSignal
{
    private readonly SemaphoreSlim _signal = new(0, 1);

    public void Wake()
    {
        if (_signal.CurrentCount == 0)
        {
            try { _signal.Release(); } catch (SemaphoreFullException) { }
        }
    }

    public Task WaitAsync(TimeSpan timeout, CancellationToken ct) => _signal.WaitAsync(timeout, ct);
}

/// <summary>
/// Servicio en segundo plano: calcula la hora del siguiente cambio de nivel de las partidas con algún móvil activo,
/// duerme hasta entonces y envía el aviso push con las ciegas nuevas. No guarda nada en memoria que no se pueda
/// recalcular: tras un reinicio lo saca todo de la base de datos.
/// </summary>
public class TimerScheduler(IServiceScopeFactory scopes, TimerSignal signal, TimeProvider time, ILogger<TimerScheduler> log) : BackgroundService
{
    /// <summary>Como mucho se duerme esto, por si algo cambia sin avisar.</summary>
    private static readonly TimeSpan MaxSleep = TimeSpan.FromMinutes(10);

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            TimeSpan sleep;
            try
            {
                sleep = await Tick(ct);
            }
            catch (Exception ex) when (!ct.IsCancellationRequested)
            {
                log.LogError(ex, "Error en el programador del temporizador");
                sleep = TimeSpan.FromSeconds(30);
            }

            try { await signal.WaitAsync(sleep, ct); }
            catch (OperationCanceledException) { return; }
        }
    }

    /// <summary>Envía los avisos pendientes y devuelve cuánto dormir hasta el siguiente cambio.</summary>
    public async Task<TimeSpan> Tick(CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var push = scope.ServiceProvider.GetRequiredService<IPushSender>();
        var now = time.GetUtcNow();
        var since = now - GameService.HeartbeatTimeout;

        var devices = await db.Devices.Where(d => d.ActiveTimerGameId != null && d.LastHeartbeat > since).ToListAsync(ct);
        if (devices.Count == 0) return MaxSleep;

        var gameIds = devices.Select(d => d.ActiveTimerGameId!.Value).Distinct().ToList();
        var games = await db.Games.Where(g => gameIds.Contains(g.Id) && g.Status != GameStatus.Finished).ToListAsync(ct);

        DateTimeOffset? next = null;
        foreach (var game in games)
        {
            var state = Clock.State(game, now);
            if (state.LevelIndex > game.LastNotifiedLevel)
            {
                var level = game.Levels[state.LevelIndex];
                var body = level.IsBreak
                    ? $"Descanso de {level.Minutes} min"
                    : $"Ciegas {level.Small}/{level.Big}" + (level.Ante > 0 ? $", ante {level.Ante}" : "") + $" · {level.Minutes} min";
                var message = new PushMessage($"{game.Name}: nivel {state.LevelIndex + 1}", body, $"/games/{game.Id}", $"level-{game.Id}");
                foreach (var d in devices.Where(d => d.ActiveTimerGameId == game.Id))
                {
                    if (!await push.Send(d, message, ct))
                    {
                        // La suscripción ya no existe: se olvida para no reintentar.
                        d.PushEndpoint = null;
                        d.PushP256dh = null;
                        d.PushAuth = null;
                    }
                }
            }
            // Si se vuelve atrás de nivel, se vuelve a avisar al pasar otra vez.
            game.LastNotifiedLevel = state.LevelIndex;
            if (state.NextChangeAt is { } at && (next is null || at < next)) next = at;
        }
        await db.SaveChangesAsync(ct);

        if (next is null) return MaxSleep;
        var wait = next.Value - time.GetUtcNow() + TimeSpan.FromMilliseconds(500);
        return wait < TimeSpan.Zero ? TimeSpan.Zero : wait > MaxSleep ? MaxSleep : wait;
    }
}
