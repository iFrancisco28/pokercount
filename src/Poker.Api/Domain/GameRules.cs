namespace Poker.Api.Domain;

/// <summary>Reglas de una partida que no dependen de la base de datos.</summary>
public static class GameRules
{
    public const int MaxPlayers = 50;
    // Muy por encima de cualquier partida real; evitan cuentas que se salgan de rango.
    private const int MaxRebuys = 1000;
    private const long MaxPoints = 1_000_000_000_000;

    public static void EnsureRebuys(int rebuys)
    {
        if (rebuys < 0) throw new DomainException("Los rebuys no pueden ser negativos.");
        if (rebuys > MaxRebuys) throw new DomainException("Demasiados rebuys.");
    }

    private static void EnsurePoints(long? points)
    {
        if (points < 0) throw new DomainException("Las fichas no pueden ser negativas.");
        if (points > MaxPoints) throw new DomainException("Demasiadas fichas.");
    }

    public static void ValidateChips(IReadOnlyList<ChipColor>? chips)
    {
        if (chips is null or { Count: 0 }) throw new DomainException("Añade al menos un color de ficha.");
        if (chips.Count > 20) throw new DomainException("Como mucho 20 colores.");
        if (chips.Any(c => c.Color?.Length > 30)) throw new DomainException("Nombre de color demasiado largo.");
        if (chips.Any(c => c.Value > 10_000_000 || c.CountPerPlayer > 10_000)) throw new DomainException("Valores de fichas demasiado grandes.");
        if (chips.Any(c => string.IsNullOrWhiteSpace(c.Color))) throw new DomainException("Cada ficha necesita un color.");
        if (chips.Any(c => c.Value <= 0)) throw new DomainException("El valor de cada ficha debe ser mayor que 0.");
        if (chips.Any(c => c.CountPerPlayer < 0)) throw new DomainException("El número de fichas no puede ser negativo.");
        if (chips.Select(c => c.Color.Trim().ToLowerInvariant()).Distinct().Count() != chips.Count)
            throw new DomainException("Hay colores repetidos.");
        if (chips.Sum(c => c.Value * c.CountPerPlayer) <= 0) throw new DomainException("Cada jugador debe recibir alguna ficha.");
    }

    public static void ValidateSettings(PayoutMode mode, long buyIn, long rebuy, IReadOnlyList<ChipColor>? chips,
        IReadOnlyList<BlindLevel>? levels, IReadOnlyList<int>? percents)
    {
        if (buyIn <= 0) throw new DomainException("El buy-in debe ser mayor que 0.");
        if (rebuy < 0) throw new DomainException("El rebuy no puede ser negativo.");
        if (buyIn > 10_000_000 || rebuy > 10_000_000) throw new DomainException("Importe demasiado grande.");
        ValidateChips(chips);
        Clock.ValidateLevels(levels);
        if (mode == PayoutMode.TopPercent) Payouts.ValidatePercents(percents ?? []);
    }

    public static void AddRebuy(Game game, GamePlayer player, int delta)
    {
        EnsureOpen(game);
        if (player.Rebuys + delta < 0) throw new DomainException("No hay rebuys que quitar.");
        EnsureRebuys(player.Rebuys + delta);
        player.Rebuys += delta;
        // Quien recompra después de caer vuelve a la mesa.
        if (delta > 0 && player.OutOrder is not null && game.PayoutMode != PayoutMode.Cash)
        {
            player.OutOrder = null;
            SetChips(game, player, null, null);
        }
    }

    /// <summary>El jugador se va o cae: queda registrado con sus fichas y su orden de salida.</summary>
    public static void Out(Game game, GamePlayer player, long? finalChips)
    {
        EnsureOpen(game);
        if (player.OutOrder is not null) throw new DomainException("Ese jugador ya está fuera.");
        if (game.PayoutMode == PayoutMode.Cash)
        {
            if (finalChips is null or < 0) throw new DomainException("Indica con cuántas fichas se va.");
            EnsurePoints(finalChips);
            player.FinalChips = finalChips;
        }
        else
        {
            if (game.Players.Count(p => p.OutOrder is null) <= 1) throw new DomainException("Es el último jugador en pie: termina la partida.");
            player.FinalChips = 0;
        }
        player.OutOrder = (game.Players.Max(p => p.OutOrder) ?? 0) + 1;
    }

    /// <summary>Apunta los puntos de un jugador y, si cuadran con ellos, las fichas de cada color que contó.</summary>
    public static void SetChips(Game game, GamePlayer player, long? points, IReadOnlyList<int>? counts)
    {
        EnsurePoints(points);
        if (counts?.Any(c => c < 0) == true) throw new DomainException("Las fichas no pueden ser negativas.");
        player.FinalChips = points;
        var matches = counts is not null && counts.Count == game.Chips.Count
            && game.Chips.Zip(counts, (chip, count) => chip.Value * count).Sum() == points;
        player.FinalChipCounts = matches ? [.. counts!] : [];
    }

    public static void Back(Game game, GamePlayer player)
    {
        EnsureOpen(game);
        player.OutOrder = null;
        SetChips(game, player, null, null);
    }

    public static void Pause(Game game, DateTimeOffset now)
    {
        EnsureOpen(game);
        if (game.Status == GameStatus.Paused) return;
        game.Status = GameStatus.Paused;
        game.Pauses = [.. game.Pauses, new PausePeriod { Start = now }];
    }

    public static void Resume(Game game, DateTimeOffset now)
    {
        EnsureOpen(game);
        if (game.Status != GameStatus.Paused) return;
        game.Status = GameStatus.Running;
        game.Pauses = game.Pauses.Select(p => p.End is null ? new PausePeriod { Start = p.Start, End = now } : p).ToList();
    }

    /// <summary>Salta al nivel siguiente o vuelve al anterior moviendo la hora de inicio.</summary>
    public static void ShiftLevel(Game game, int delta, DateTimeOffset now)
    {
        EnsureOpen(game);
        var state = Clock.State(game, now);
        var target = Math.Clamp(state.LevelIndex + delta, 0, game.Levels.Count - 1);
        SetActiveSeconds(game, game.Levels.Take(target).Sum(l => l.Minutes * 60.0), now);
    }

    /// <summary>
    /// Hace que el tiempo de juego pase a ser el indicado. Las pausas pasadas se condensan en la nueva hora de inicio
    /// (quedan en el registro de cambios); si está en pausa, la pausa sigue abierta desde ahora.
    /// </summary>
    public static void SetActiveSeconds(Game game, double seconds, DateTimeOffset now)
    {
        game.StartedAt = now.AddSeconds(-seconds);
        game.Pauses = game.Status == GameStatus.Paused ? [new PausePeriod { Start = now }] : [];
    }

    /// <summary>Cierra la partida. En modo cash recibe las fichas finales de quien sigue en la mesa.</summary>
    public static List<PlayerResult> Finish(Game game, IReadOnlyDictionary<Guid, long>? finalChips, DateTimeOffset now, bool acceptChipMismatch = false)
    {
        EnsureOpen(game);
        game.AcceptChipMismatch = acceptChipMismatch;
        if (game.PayoutMode == PayoutMode.Cash && finalChips is not null)
        {
            foreach (var p in game.Players.Where(p => p.OutOrder is null))
                {
                if (!finalChips.TryGetValue(p.PersonId, out var chips)) continue;
                EnsurePoints(chips);
                p.FinalChips = chips;
            }
        }
        var results = Payouts.Calculate(game); // lanza si falta algo, antes de cambiar el estado
        if (game.Status == GameStatus.Paused) Resume(game, now);
        game.Status = GameStatus.Finished;
        game.FinishedAt = now;
        return results;
    }

    public static void EnsureOpen(Game game)
    {
        if (game.Status == GameStatus.Finished) throw new DomainException("La partida ya está terminada.");
    }
}
