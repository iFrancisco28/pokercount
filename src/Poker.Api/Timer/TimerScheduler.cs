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

    /// <summary>True si alguien lo ha despertado; false si se ha cumplido el tiempo.</summary>
    public Task<bool> WaitAsync(TimeSpan timeout, CancellationToken ct) => _signal.WaitAsync(timeout, ct);
}

/// <summary>
/// Mantiene despierto el servidor gratuito. Azure lo duerme tras un rato sin visitas: en una partida no habría quien mandara los
/// avisos (los móviles bloqueados no llaman) y, el resto del tiempo, el primero en entrar esperaría a que arrancase.
/// Sale barato: despierto y sin visitas gasta menos de 1 minuto al día de los 60 de CPU gratis.
/// </summary>
public class KeepAwake(ILogger<KeepAwake> log)
{
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(10) };
    /// <summary>Solo existe en Azure App Service.</summary>
    private readonly string? _host = Environment.GetEnvironmentVariable("WEBSITE_HOSTNAME");

    public virtual async Task Ping(CancellationToken ct)
    {
        if (string.IsNullOrEmpty(_host)) return;
        try { using var _ = await _http.GetAsync($"https://{_host}/api/health", ct); }
        catch (Exception ex) when (!ct.IsCancellationRequested) { log.LogWarning("No se pudo mantener despierto el servidor: {Error}", ex.Message); }
    }
}

/// <summary>
/// Servicio en segundo plano: calcula la hora del siguiente cambio de nivel de las partidas con algún móvil activo,
/// duerme hasta entonces y envía el aviso push con las ciegas nuevas. No guarda nada en memoria que no se pueda
/// recalcular: tras un reinicio lo saca todo de la base de datos.
/// </summary>
public class TimerScheduler(IServiceScopeFactory scopes, TimerSignal signal, TimeProvider time, ILogger<TimerScheduler> log, IPushSender push, KeepAwake awake) : BackgroundService
{
    /// <summary>Cada cuánto se visita a sí mismo para que Azure no lo duerma.</summary>
    private static readonly TimeSpan AwakeSleep = TimeSpan.FromMinutes(4);
    /// <summary>
    /// Sin nada que anunciar, cada cuánto se mira la base de datos por si algo cambió sin avisar. Poco, a propósito: cada consulta
    /// despierta a Neon 5 minutos, y mirarla sin parar agotaría sus horas gratis del mes.
    /// </summary>
    private static readonly TimeSpan IdleCheck = TimeSpan.FromHours(2);

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            TimeSpan? wait;
            try
            {
                wait = await Tick(ct);
            }
            catch (Exception ex) when (!ct.IsCancellationRequested)
            {
                log.LogError(ex, "Error en el programador del temporizador");
                wait = TimeSpan.FromSeconds(30);
            }

            try { await Wait(wait, ct); }
            catch (OperationCanceledException) { return; }
        }
    }

    /// <summary>
    /// Espera hasta el siguiente aviso (null si no hay ninguno pendiente) o hasta que alguien avise de un cambio, sin tocar la base de datos.
    /// Mientras, se visita de vez en cuando, también si los niveles son muy cortos.
    /// </summary>
    public async Task Wait(TimeSpan? next, CancellationToken ct)
    {
        var left = next ?? IdleCheck;
        _ = awake.Ping(ct); // sin esperarla: un aviso no puede salir tarde por esto
        while (left > AwakeSleep)
        {
            if (await signal.WaitAsync(AwakeSleep, ct)) return;
            left -= AwakeSleep;
            _ = awake.Ping(ct);
        }
        await signal.WaitAsync(left, ct);
    }

    /// <summary>Envía los avisos pendientes y devuelve cuánto falta para el siguiente cambio (null si no hay ninguno por anunciar).</summary>
    public async Task<TimeSpan?> Tick(CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        await scope.ServiceProvider.GetRequiredService<DatabaseSetup>().Ready;
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var now = time.GetUtcNow();

        // Todos los que lo activaron, aunque lleven rato sin dar señales: un móvil bloqueado es justo el que necesita el aviso.
        var devices = await db.Devices.Where(d => d.ActiveTimerGameId != null).ToListAsync(ct);
        if (devices.Count == 0) return null;

        var gameIds = devices.Select(d => d.ActiveTimerGameId!.Value).Distinct().ToList();
        var games = await db.Games.AsNoTracking().Where(g => gameIds.Contains(g.Id) && g.Status != GameStatus.Finished).ToListAsync(ct);

        DateTimeOffset? next = null;
        foreach (var game in games)
        {
            var state = Clock.State(game, now);
            // Se apunta antes de avisar y con una sola orden: ni se repite el aviso ni choca con quien esté tocando la partida.
            // Si se vuelve atrás de nivel, se apunta igual, para avisar al pasar otra vez.
            var claimed = state.LevelIndex != game.LastNotifiedLevel && await db.Games
                .Where(g => g.Id == game.Id && g.LastNotifiedLevel == game.LastNotifiedLevel)
                .ExecuteUpdateAsync(s => s.SetProperty(g => g.LastNotifiedLevel, state.LevelIndex), ct) == 1;
            if (claimed && state.LevelIndex > game.LastNotifiedLevel)
            {
                var message = PushTexts.Level(game, state.LevelIndex);
                // A la vez: si un servicio tarda, los demás móviles no esperan.
                await Task.WhenAll(devices.Where(d => d.ActiveTimerGameId == game.Id).Select(async d =>
                {
                    if (await push.Send(d, message, ct) == PushResult.Gone) d.ForgetPush();
                }));
            }
            if (state.NextChangeAt is { } at && (next is null || at < next)) next = at;
        }
        await db.SaveChangesAsync(ct);

        if (next is null) return null;
        var wait = next.Value - time.GetUtcNow() + TimeSpan.FromMilliseconds(500);
        return wait < TimeSpan.Zero ? TimeSpan.Zero : wait;
    }
}
