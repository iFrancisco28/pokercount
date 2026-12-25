using Microsoft.EntityFrameworkCore;
using Poker.Api.Data;
using Poker.Api.Domain;

namespace Poker.Api.Api;

public static class GameEndpoints
{
    public static void MapGameEndpoints(this IEndpointRouteBuilder app)
    {
        var t = app.MapGroup("/api/tricounts/{id:guid}/games").WithTags("Games").RequireAuthorization();

        t.MapGet("/", async (Guid id, bool? includeDeleted, AppDbContext db, Access access) =>
        {
            var rights = await access.Rights(id);
            var query = (includeDeleted ?? false) ? db.Games.IgnoreQueryFilters() : db.Games;
            var games = await query.Include(x => x.Players).Where(x => x.TricountId == id).OrderByDescending(x => x.Date ?? x.StartedAt).ToListAsync();
            return games.Select(x => new GameSummaryDto(x.Id, x.Name, x.Status, x.PayoutMode, x.PlayedOn, x.FinishedAt,
                x.Players.Count, Payouts.Pot(x), x.IsDeleted, rights.CanEdit(x))).ToList();
        }).WithName("ListGames");

        // Quién gana más en el grupo. Sale del movimiento de cada partida cerrada, que tiene una línea por jugador.
        t.MapGet("/ranking", async (Guid id, AppDbContext db, Access access) =>
        {
            await access.Member(id);
            var nets = await db.Movements.Where(m => m.TricountId == id && m.GameId != null).SelectMany(m => m.Lines, (m, l) => new { m.GameId, l.PersonId, l.AmountCents })
                .Where(x => db.Games.Any(game => game.Id == x.GameId && game.Status == GameStatus.Finished && game.Players.Any(p => p.PersonId == x.PersonId))).ToListAsync();
            var people = await db.People.IgnoreQueryFilters().Where(p => p.TricountId == id).ToDictionaryAsync(p => p.Id);
            return nets.GroupBy(x => x.PersonId).Select(x => new RankingDto(x.Key, people[x.Key].Name, people[x.Key].IsGuest,
                    x.Count(), x.Count(n => n.AmountCents > 0), x.Sum(n => n.AmountCents), x.Max(n => n.AmountCents)))
                .OrderByDescending(r => r.NetCents).ThenBy(r => r.Name).ToList();
        }).WithName("GetRanking");

        t.MapPost("/", async (Guid id, CreateGameRequest req, AppDbContext db, Access access, GameService games, ChangeNotifier notify) =>
        {
            var me = await access.Member(id);
            if (req.Id is { } sent && await db.Games.IgnoreQueryFilters().Include(x => x.Players).FirstOrDefaultAsync(x => x.Id == sent && x.TricountId == id) is { } already)
                return await games.ToDto(already);
            GameRules.ValidateSettings(req.PayoutMode, req.BuyInCents, req.RebuyCents, req.Chips, req.Levels, req.PrizePercents);
            var playerIds = (req.PlayerPersonIds ?? []).Distinct().ToList();
            if (playerIds.Count > GameRules.MaxPlayers) throw new DomainException($"Como mucho {GameRules.MaxPlayers} jugadores.");
            if (playerIds.Count < 2) throw new DomainException("Hacen falta al menos 2 jugadores.");
            foreach (var pid in playerIds) await access.PersonIn(id, pid);

            var game = new Game
            {
                Id = MovementEndpoints.NewId(req.Id),
                TricountId = id,
                Name = TricountEndpoints.Clean(req.Name, 80, "nombre de la partida"),
                CreatedByPersonId = me.Id,
                PayoutMode = req.PayoutMode,
                BuyInCents = req.BuyInCents,
                RebuyCents = req.RebuyCents,
                Chips = req.Chips,
                Levels = req.Levels,
                PrizePercents = req.PayoutMode == PayoutMode.TopPercent ? req.PrizePercents! : [],
                StartedAt = games.Now,
                Date = games.Day(req.Date),
            };
            game.Players = playerIds.Select(pid => new GamePlayer { TricountId = id, GameId = game.Id, PersonId = pid }).ToList();
            db.Games.Add(game);
            var saved = await games.Save(game);
            await notify.GameCreated(game);
            return saved.Game;
        }).WithName("CreateGame");

        var g = app.MapGroup("/api/games/{gameId:guid}").WithTags("Games").RequireAuthorization();

        g.MapGet("/", async (Guid gameId, Access access, GameService games) =>
            await games.ToDto(await access.Game(gameId, includeDeleted: true))).WithName("GetGame");

        // Barata a propósito: los móviles con la partida abierta la preguntan cada pocos segundos.
        g.MapGet("/revision", async (Guid gameId, AppDbContext db, Access access) =>
        {
            var email = access.Email;
            var revision = await db.Games.IgnoreQueryFilters()
                .Where(x => x.Id == gameId && db.People.Any(p => p.TricountId == x.TricountId && p.AccountEmail == email))
                .Select(x => (int?)x.Revision).FirstOrDefaultAsync();
            return new RevisionDto(revision ?? throw new NotFoundException("No existe esa partida."));
        }).WithName("GetGameRevision");

        g.MapPut("/settings", async (Guid gameId, GameSettingsRequest req, Access access, GameService games, ChangeNotifier notify) =>
        {
            var game = await access.EditableGame(gameId);
            if (req.Revision is { } seen && seen != game.Revision)
                throw new ConflictException("Alguien ha cambiado la partida mientras editabas. Vuelve a abrir los ajustes.");
            GameRules.ValidateSettings(req.PayoutMode, req.BuyInCents, req.RebuyCents, req.Chips, req.Levels, req.PrizePercents);
            game.Name = TricountEndpoints.Clean(req.Name, 80, "nombre de la partida");
            game.Date = games.Day(req.Date) ?? game.Date;
            game.PayoutMode = req.PayoutMode;
            game.BuyInCents = req.BuyInCents;
            game.RebuyCents = req.RebuyCents;
            game.Chips = req.Chips;
            game.Levels = req.Levels;
            game.PrizePercents = req.PayoutMode == PayoutMode.TopPercent ? req.PrizePercents! : [];
            var saved = await games.Save(game);
            await notify.GameSettings(game);
            return saved;
        }).WithName("UpdateGameSettings");

        g.MapPost("/players", async (Guid gameId, AddPlayerRequest req, Access access, GameService games, ChangeNotifier notify) =>
        {
            var game = await access.EditableGame(gameId);
            await access.PersonIn(game.TricountId, req.PersonId);
            if (game.Players.Any(p => p.PersonId == req.PersonId)) throw new DomainException("Ya está jugando.");
            if (game.Players.Count >= GameRules.MaxPlayers) throw new DomainException($"Como mucho {GameRules.MaxPlayers} jugadores.");
            game.Players.Add(new GamePlayer { TricountId = game.TricountId, GameId = game.Id, PersonId = req.PersonId });
            var saved = await games.Save(game);
            await notify.PlayerAdded(game, req.PersonId);
            return saved;
        }).WithName("AddGamePlayer");

        g.MapDelete("/players/{personId:guid}", async (Guid gameId, Guid personId, AppDbContext db, Access access, GameService games, ChangeNotifier notify) =>
        {
            var game = await access.EditableGame(gameId);
            var player = Player(game, personId);
            if (game.Players.Count <= 2) throw new DomainException("Una partida necesita al menos 2 jugadores.");
            game.Players.Remove(player);
            db.GamePlayers.Remove(player);
            var saved = await games.Save(game);
            await notify.PlayerRemoved(game, personId);
            return saved;
        }).WithName("RemoveGamePlayer");

        // Corrección libre de un jugador; vale también con la partida cerrada (se recalcula el movimiento).
        g.MapPut("/players/{personId:guid}", async (Guid gameId, Guid personId, EditPlayerRequest req, Access access, GameService games, ChangeNotifier notify) =>
        {
            var game = await access.EditableGame(gameId);
            var player = Player(game, personId);
            GameRules.EnsureRebuys(req.Rebuys);
            if (req.OutOrder is < 1 or > 1000) throw new DomainException("El orden de salida empieza en 1.");
            if (req.OutOrder is { } o && game.Players.Any(p => p != player && p.OutOrder == o))
                throw new DomainException("Otro jugador ya tiene ese orden de salida.");
            player.Rebuys = req.Rebuys;
            GameRules.SetChips(game, player, req.FinalChips, req.ChipCounts);
            player.OutOrder = req.OutOrder;
            var saved = await games.Save(game);
            await notify.GameCorrected(game);
            return saved;
        }).WithName("EditGamePlayer");

        g.MapPost("/players/{personId:guid}/rebuy", async (Guid gameId, Guid personId, RebuyRequest req, Access access, GameService games) =>
        {
            var game = await access.EditableGame(gameId);
            if (req.Delta is not (1 or -1)) throw new DomainException("Solo se añade o quita un rebuy cada vez.");
            GameRules.AddRebuy(game, Player(game, personId), req.Delta);
            return await games.Save(game);
        }).WithName("Rebuy");

        g.MapPost("/players/{personId:guid}/out", async (Guid gameId, Guid personId, OutRequest req, Access access, GameService games) =>
        {
            var game = await access.EditableGame(gameId);
            var player = Player(game, personId);
            GameRules.Out(game, player, req.FinalChips);
            GameRules.SetChips(game, player, player.FinalChips, req.ChipCounts);
            return await games.Save(game);
        }).WithName("PlayerOut");

        g.MapPost("/players/{personId:guid}/back", async (Guid gameId, Guid personId, Access access, GameService games) =>
        {
            var game = await access.EditableGame(gameId);
            GameRules.Back(game, Player(game, personId));
            return await games.Save(game);
        }).WithName("PlayerBack");

        g.MapPost("/pause", async (Guid gameId, Access access, GameService games) =>
        {
            var game = await access.EditableGame(gameId);
            GameRules.Pause(game, games.Now);
            return await games.Save(game);
        }).WithName("PauseGame");

        g.MapPost("/resume", async (Guid gameId, Access access, GameService games) =>
        {
            var game = await access.EditableGame(gameId);
            GameRules.Resume(game, games.Now);
            return await games.Save(game);
        }).WithName("ResumeGame");

        g.MapPost("/level", async (Guid gameId, ShiftLevelRequest req, Access access, GameService games) =>
        {
            var game = await access.EditableGame(gameId);
            GameRules.ShiftLevel(game, req.Delta, games.Now);
            return await games.Save(game);
        }).WithName("ShiftLevel");

        g.MapPost("/finish", async (Guid gameId, FinishRequest req, AppDbContext db, Access access, GameService games, ChangeNotifier notify) =>
        {
            var game = await access.EditableGame(gameId);
            // Save ve la partida terminada y crea su movimiento en el tricount.
            GameRules.Finish(game, req.FinalChips?.ToDictionary(x => x.PersonId, x => x.Chips), games.Now, req.AcceptChipMismatch ?? false);
            foreach (var f in req.FinalChips ?? [])
                if (game.Players.FirstOrDefault(p => p.PersonId == f.PersonId) is { } p && p.FinalChips == f.Chips)
                    GameRules.SetChips(game, p, f.Chips, f.ChipCounts);
            // Los móviles dejan de tener el temporizador de esta partida.
            foreach (var d in await db.Devices.Where(d => d.ActiveTimerGameId == game.Id).ToListAsync()) d.ActiveTimerGameId = null;
            var saved = await games.Save(game);
            await notify.GameFinished(game);
            return saved;
        }).WithName("FinishGame");

        g.MapDelete("/", async (Guid gameId, AppDbContext db, Access access, GameService games, ChangeNotifier notify) =>
        {
            var game = await access.EditableGame(gameId);
            game.IsDeleted = true;
            game.Revision++;
            var movement = await db.Movements.FirstOrDefaultAsync(m => m.GameId == game.Id);
            if (movement is not null) movement.IsDeleted = true;
            foreach (var d in await db.Devices.Where(d => d.ActiveTimerGameId == game.Id).ToListAsync()) d.ActiveTimerGameId = null;
            await db.SaveChangesAsync();
            await notify.GameDeleted(game);
            return Results.NoContent();
        }).WithName("DeleteGame");

        g.MapPost("/restore", async (Guid gameId, AppDbContext db, Access access, GameService games, ChangeNotifier notify) =>
        {
            var game = await access.EditableGame(gameId, includeDeleted: true);
            game.IsDeleted = false;
            var movement = await db.Movements.IgnoreQueryFilters().FirstOrDefaultAsync(m => m.GameId == game.Id);
            if (movement is not null) movement.IsDeleted = false;
            var saved = await games.Save(game);
            await notify.GameRestored(game);
            return saved;
        }).WithName("RestoreGame");
    }

    private static GamePlayer Player(Game game, Guid personId) =>
        game.Players.FirstOrDefault(p => p.PersonId == personId) ?? throw new DomainException("Esa persona no juega esta partida.");
}
