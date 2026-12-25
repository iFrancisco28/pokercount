using Microsoft.EntityFrameworkCore;
using Poker.Api.Data;
using Poker.Api.Domain;
using Poker.Api.Timer;

namespace Poker.Api.Api;

public class GameService(AppDbContext db, TimeProvider time, TimerSignal signal, Access access)
{
    public DateTimeOffset Now => time.GetUtcNow();

    /// <summary>El día elegido para una partida. Se deja un día de margen por las zonas horarias.</summary>
    public DateTimeOffset? Day(DateTimeOffset? date)
    {
        if (date is null) return null;
        if (date > Now.AddDays(1) || date.Value.Year < 2000) throw new DomainException("Revisa la fecha: no puede ser futura.");
        return date.Value.ToUniversalTime();
    }

    public async Task<GameDto> ToDto(Game game)
    {
        var now = Now;
        var names = await db.People.IgnoreQueryFilters().Where(p => p.TricountId == game.TricountId).ToDictionaryAsync(p => p.Id, p => p.Name);
        var positions = Payouts.Positions(game);
        Dictionary<Guid, PlayerResult>? results = null;
        if (game.Status == GameStatus.Finished)
        {
            try { results = Payouts.Calculate(game).ToDictionary(r => r.PersonId); }
            catch (DomainException) { /* datos incompletos tras una corrección: se muestran sin resultado */ }
        }
        var movementId = await db.Movements.Where(m => m.GameId == game.Id).Select(m => (Guid?)m.Id).FirstOrDefaultAsync();
        // Cuenta quien lo activó, dé o no señales: con el móvil bloqueado la página puede quedarse congelada y la pista sigue sonando.
        var active = await db.Devices.CountAsync(d => d.ActiveTimerGameId == game.Id);

        var players = game.Players
            .OrderBy(p => p.OutOrder is null ? 0 : 1).ThenByDescending(p => p.OutOrder).ThenBy(p => names.GetValueOrDefault(p.PersonId))
            .Select(p =>
            {
                var r = results?.GetValueOrDefault(p.PersonId);
                return new GamePlayerDto(p.PersonId, names.GetValueOrDefault(p.PersonId, "?"), p.Rebuys, p.FinalChips, p.FinalChipCounts, p.OutOrder,
                    positions[p.PersonId], Payouts.PaidIn(game, p), r?.PayoutCents, r?.NetCents);
            }).ToList();

        return new GameDto(game.Id, game.TricountId, game.Name, game.Status, game.PayoutMode, game.BuyInCents, game.RebuyCents,
            game.Chips, game.Levels, game.PrizePercents, game.StartingStack, Payouts.Pot(game), Payouts.ExpectedChips(game),
            (double)Payouts.ChipValueCents(game), Payouts.RebuyChips(game), game.AcceptChipMismatch,
            game.StartedAt, game.PlayedOn, game.FinishedAt, movementId, players, ClockDto(game, now), active, game.IsDeleted, game.Revision, await access.CanEdit(game));
    }

    public static ClockDto ClockDto(Game game, DateTimeOffset now)
    {
        var s = Clock.State(game, now);
        return new ClockDto(s.LevelIndex, s.ElapsedSeconds, s.RemainingSeconds, s.IsPaused, s.NextChangeAt, s.UpcomingChanges.ToList(), now, ClockVersion(game));
    }

    /// <summary>Cambia cuando cambia algo que mueve los pitidos: así los móviles saben que tienen que reconstruir la pista.</summary>
    public static string ClockVersion(Game game)
    {
        var key = string.Join("|", game.Status, game.StartedAt.UtcTicks,
            string.Join(",", game.Pauses.Select(p => $"{p.Start.UtcTicks}-{p.End?.UtcTicks}")),
            string.Join(",", game.Levels.Select(l => l.Minutes)));
        return Convert.ToHexString(System.Security.Cryptography.SHA1.HashData(System.Text.Encoding.UTF8.GetBytes(key)))[..12];
    }

    /// <summary>Guarda los cambios de la partida. Si ya estaba cerrada, recalcula su movimiento y avisa si hay reembolsos posteriores.</summary>
    public async Task<GameActionResult> Save(Game game)
    {
        game.Revision++;
        string? warning = null;
        if (game.Status == GameStatus.Finished)
        {
            // Al corregir una partida cash ya cerrada, el recuento puede no cuadrar mientras se corrige jugador a jugador:
            // se reparte en proporción y se avisa, hasta que vuelva a cuadrar.
            string? chipsWarning = null;
            if (game.PayoutMode == PayoutMode.Cash && game.Players.All(p => p.FinalChips is not null))
            {
                var counted = game.Players.Sum(p => p.FinalChips!.Value);
                game.AcceptChipMismatch = !Payouts.ChipsMatch(game, counted);
                if (game.AcceptChipMismatch) chipsWarning = Payouts.MismatchMessage(game, counted);
            }
            warning = await SyncMovement(game, Payouts.Calculate(game));
            warning = string.Join(" ", new[] { chipsWarning, warning }.Where(w => w is not null)) is { Length: > 0 } w ? w : null;
        }
        await db.SaveChangesAsync();
        signal.Wake();
        return new GameActionResult(await ToDto(game), warning);
    }

    /// <summary>Crea o actualiza el movimiento de tipo partida: cada jugador recibe lo que cobra menos lo que puso.</summary>
    public async Task<string?> SyncMovement(Game game, List<PlayerResult> results)
    {
        if (results.Sum(r => r.NetCents) != 0) throw new InvalidOperationException("El reparto no cuadra.");
        var movement = await db.Movements.IgnoreQueryFilters().Include(m => m.Lines).FirstOrDefaultAsync(m => m.GameId == game.Id);
        string? warning = null;
        if (movement is null)
        {
            movement = new Movement { TricountId = game.TricountId, Type = MovementType.Game, GameId = game.Id, Date = game.Date ?? game.FinishedAt ?? Now, RecordedByPersonId = game.CreatedByPersonId };
            db.Movements.Add(movement);
        }
        else
        {
            var players = results.Select(r => r.PersonId).ToList();
            var later = await db.Movements.AnyAsync(m => m.TricountId == game.TricountId && m.Type == MovementType.Reimbursement
                && m.CreatedAt > movement.CreatedAt && m.Lines.Any(l => players.Contains(l.PersonId)));
            var changed = results.Any(r => movement.Lines.FirstOrDefault(l => l.PersonId == r.PersonId)?.AmountCents != r.NetCents);
            if (later && changed)
                warning = "Se ha recalculado la partida y ya había reembolsos marcados como hechos después de ella: revisa los saldos.";
            movement.IsDeleted = game.IsDeleted;
            movement.Date = game.Date ?? movement.Date;
        }

        foreach (var line in movement.Lines.Where(l => results.All(r => r.PersonId != l.PersonId)))
            line.AmountCents = 0; // quien ya no juega se queda a 0; no se borra nada
        foreach (var r in results)
        {
            var line = movement.Lines.FirstOrDefault(l => l.PersonId == r.PersonId);
            if (line is null)
            {
                line = new MovementLine { TricountId = game.TricountId, MovementId = movement.Id, PersonId = r.PersonId };
                movement.Lines.Add(line);
            }
            line.AmountCents = r.NetCents;
        }
        return warning;
    }
}
