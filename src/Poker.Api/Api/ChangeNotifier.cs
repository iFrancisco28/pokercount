using Microsoft.EntityFrameworkCore;
using Poker.Api.Auth;
using Poker.Api.Data;
using Poker.Api.Domain;
using Poker.Api.Timer;

namespace Poker.Api.Api;

/// <summary>
/// Avisa a los implicados cuando otra persona apunta, cambia o borra algo suyo. A quien lo hace no: ya lo sabe.
/// Queda en sus novedades, dentro de la app, y además se manda a sus móviles.
/// Los rebuys, salidas y pausas de una partida en marcha no avisan: quien juega los está viendo, y serían decenas en una noche.
/// </summary>
public class ChangeNotifier(AppDbContext db, ICurrentUser user, IPushSender push, IServiceScopeFactory scopes, TimeProvider time, ILogger<ChangeNotifier> log)
{
    /// <summary>Sin cobertura, un cambio en las cuentas sigue interesando unos días.</summary>
    private static readonly TimeSpan Ttl = TimeSpan.FromDays(3);

    /// <summary>Las novedades más viejas se borran: para mirar atrás está el registro de cambios.</summary>
    private static readonly TimeSpan Keep = TimeSpan.FromDays(60);

    public Task GameCreated(Game g) => About(g, "created", who => ($"{who} te ha apuntado a «{g.Name}»", _ => $"Entrada: {Euros(g.BuyInCents)}"));
    public Task GameSettings(Game g) => g.Status == GameStatus.Finished ? GameCorrected(g)
        : About(g, "settings", who => ($"{who} ha cambiado «{g.Name}»", _ => "Hay ajustes nuevos en la partida."));
    public Task GameFinished(Game g) => About(g, "finished", _ => ($"«{g.Name}» ha terminado", id => Result(g, id)));
    public Task GameDeleted(Game g) => About(g, "deleted", who => ($"{who} ha borrado «{g.Name}»", _ => "Ya no cuenta en los saldos. Se puede recuperar."));
    public Task GameRestored(Game g) => About(g, "restored", who => ($"{who} ha recuperado «{g.Name}»", id => g.Status == GameStatus.Finished ? Result(g, id) : "Vuelve a estar en juego."));

    /// <summary>Un cambio en una partida ya cerrada mueve los saldos.</summary>
    public Task GameCorrected(Game g, Guid? alsoTo = null) => g.Status != GameStatus.Finished ? Task.CompletedTask
        : About(g, "corrected", who => ($"{who} ha corregido «{g.Name}»", id => Result(g, id)), alsoTo);

    public Task PlayerAdded(Game g, Guid personId) => g.Status == GameStatus.Finished ? GameCorrected(g)
        : Send(g.TricountId, [personId], who => ($"{who} te ha apuntado a «{g.Name}»", _ => $"Entrada: {Euros(g.BuyInCents)}"), $"/games/{g.Id}", $"game-{g.Id}-created");
    public Task PlayerRemoved(Game g, Guid personId) => g.Status == GameStatus.Finished ? GameCorrected(g, personId)
        : Send(g.TricountId, [personId], who => ($"{who} te ha quitado de «{g.Name}»", _ => "Ya no cuentas en esa partida."), $"/games/{g.Id}", $"game-{g.Id}-removed");

    /// <param name="before">Cómo estaba antes, si se ha cambiado: quien ya no sale en él también tiene que saberlo.</param>
    /// <param name="partsBefore">En un gasto, lo que le tocaba a cada uno.</param>
    public async Task Movement(Movement m, string verb, string? before = null, IEnumerable<Guid>? peopleBefore = null, Dictionary<Guid, long>? partsBefore = null)
    {
        var what = m.Type switch { MovementType.Debt => "una deuda", MovementType.Expense => "un gasto", MovementType.Income => "un ingreso", _ => "un pago" };
        var now = await Describe(m);
        var people = m.Lines.Select(l => l.PersonId).Concat(peopleBefore ?? []).Concat(m.RecordedByPersonId is { } r ? [r] : []);
        // En un gasto, a cada uno lo que le toca.
        string Mine(Guid id)
        {
            if (!m.IsShared) return "";
            var (part, old) = (m.Shares.FirstOrDefault(s => s.PersonId == id)?.AmountCents ?? 0, partsBefore?.GetValueOrDefault(id));
            var gone = verb == "borrado";
            return $"\nTe {(part == 0 ? $"{(gone ? "tocaba" : "toca")}: nada" : $"{(gone ? "tocaban" : "tocan")} {Euros(part)}")}{(old is { } o && o != part ? $" (antes, {Euros(o)})" : "")}";
        }
        await Send(m.TricountId, people, who => ($"{who} ha {verb} {what}", id => (before is null || before == now ? now : $"{now}\nAntes: {before}") + Mine(id)),
            $"/t/{m.TricountId}", $"movement-{m.Id}-{verb}");
    }

    /// <summary>«Ana debe 3,00 € a Luis · Cena»</summary>
    public async Task<string> Describe(Movement m)
    {
        var ids = m.Lines.Select(l => l.PersonId).ToList();
        if (m.PaidByPersonId is { } paidBy && m.IsShared)
        {
            var payer = await db.People.IgnoreQueryFilters().Where(p => p.Id == paidBy).Select(p => p.Name).FirstOrDefaultAsync() ?? "?";
            var line = $"{payer} {(m.Type == MovementType.Income ? "cobró" : "pagó")} {Euros(m.TotalCents ?? 0)}, entre {m.Shares.Count}";
            return m.Description is null ? line : $"{line} · {m.Description}";
        }
        var names = await db.People.IgnoreQueryFilters().Where(p => ids.Contains(p.Id)).ToDictionaryAsync(p => p.Id, p => p.Name);
        var sorted = m.Lines.OrderBy(l => l.AmountCents).ToList();
        string Name(MovementLine l) => names.GetValueOrDefault(l.PersonId, "?");
        var amount = Euros(sorted[^1].AmountCents);
        var text = m.Type == MovementType.Debt ? $"{Name(sorted[0])} debe {amount} a {Name(sorted[^1])}" : $"{Name(sorted[^1])} pagó {amount} a {Name(sorted[0])}";
        return m.Description is null ? text : $"{text} · {m.Description}";
    }

    public async Task Group(Guid tricountId, string verb, string body)
    {
        var t = await db.Tricounts.IgnoreQueryFilters().Where(t => t.Id == tricountId).Select(t => t.Name).FirstAsync();
        var people = await db.People.Where(p => p.TricountId == tricountId && p.AccountEmail != null).Select(p => p.Id).ToListAsync();
        await Send(tricountId, people, who => ($"{who} ha {verb} el grupo «{t}»", _ => body), "/", $"group-{tricountId}-{verb}");
    }

    private Task About(Game g, string change, Func<string, (string, Func<Guid, string>)> text, Guid? alsoTo = null) =>
        Send(g.TricountId, g.Players.Select(p => p.PersonId).Append(g.CreatedByPersonId).Concat(alsoTo is { } id ? [id] : []), text, $"/games/{g.Id}", $"game-{g.Id}-{change}");

    /// <summary>Lo guarda en las novedades de cada uno, busca los móviles y manda los avisos aparte, sin hacer esperar a quien ha hecho el cambio. Si algo falla, el cambio ya está guardado.</summary>
    private async Task Send(Guid tricountId, IEnumerable<Guid> people, Func<string, (string Title, Func<Guid, string> Body)> text, string url, string tag)
    {
        try
        {
            var email = user.Email;
            var ids = people.Distinct().ToList();
            var accounts = await db.People.Where(p => p.TricountId == tricountId && ids.Contains(p.Id) && p.AccountEmail != null && p.AccountEmail != email)
                .Select(p => new { p.Id, Email = p.AccountEmail! }).ToListAsync();
            if (accounts.Count == 0) return;
            var who = await db.People.Where(p => p.TricountId == tricountId && p.AccountEmail == email).Select(p => p.Name).FirstOrDefaultAsync() ?? "Alguien";
            var (title, body) = text(who);
            var now = time.GetUtcNow();
            await Save(accounts.Select(a => new Notice { AccountEmail = a.Email, TricountId = tricountId, At = now, Title = title, Body = body(a.Id), Url = url }).ToList());

            var emails = accounts.Select(a => a.Email).ToList();
            var devices = await db.Devices.AsNoTracking().Where(d => emails.Contains(d.AccountEmail) && d.PushEndpoint != null).ToListAsync();
            if (devices.Count == 0) return;
            var messages = devices.Select(d => (d, new PushMessage(title, body(accounts.First(a => a.Email == d.AccountEmail).Id), url, tag, Ttl, Urgent: false))).ToList();
            _ = Task.Run(() => Deliver(messages));
        }
        catch (Exception ex)
        {
            log.LogWarning(ex, "No se pudo avisar de un cambio");
        }
    }

    /// <summary>Con su propia conexión: si falla, ni estropea la petición ni deja sin aviso al móvil.</summary>
    private async Task Save(List<Notice> notices)
    {
        try
        {
            using var scope = scopes.CreateScope();
            var own = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            own.Notices.AddRange(notices);
            await own.SaveChangesAsync();
            var emails = notices.Select(n => n.AccountEmail).ToList();
            var old = time.GetUtcNow() - Keep;
            await own.Notices.Where(n => emails.Contains(n.AccountEmail) && n.At < old).ExecuteDeleteAsync();
        }
        catch (Exception ex)
        {
            log.LogWarning(ex, "No se pudo guardar una novedad");
        }
    }

    private async Task Deliver(List<(Device Device, PushMessage Message)> messages)
    {
        try
        {
            var results = await Task.WhenAll(messages.Select(async m => (m.Device, Result: await push.Send(m.Device, m.Message, CancellationToken.None))));
            var gone = results.Where(r => r.Result == PushResult.Gone).Select(r => r.Device.PushEndpoint).ToList();
            if (gone.Count == 0) return;
            using var scope = scopes.CreateScope(); // la petición que lo pidió ya ha terminado
            await scope.ServiceProvider.GetRequiredService<AppDbContext>().Devices.Where(d => gone.Contains(d.PushEndpoint))
                .ExecuteUpdateAsync(s => s.SetProperty(d => d.PushEndpoint, (string?)null).SetProperty(d => d.PushP256dh, (string?)null).SetProperty(d => d.PushAuth, (string?)null));
        }
        catch (Exception ex)
        {
            log.LogWarning(ex, "No se pudo avisar de un cambio");
        }
    }

    private static string Result(Game g, Guid personId)
    {
        long? net = null;
        try { net = Payouts.Calculate(g).FirstOrDefault(r => r.PersonId == personId)?.NetCents; }
        catch (DomainException) { /* a medio corregir: todavía no hay resultado */ }
        return net switch
        {
            null => "Mira cómo ha quedado.",
            0 => "Te quedas como estabas.",
            > 0 => $"Has ganado {Euros(net.Value)}.",
            _ => $"Has perdido {Euros(-net.Value)}.",
        };
    }

    private static string Euros(long cents) => $"{cents / 100},{cents % 100:00} €";
}
