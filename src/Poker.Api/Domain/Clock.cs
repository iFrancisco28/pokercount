namespace Poker.Api.Domain;

/// <param name="LevelIndex">Nivel actual (0 = primero).</param>
/// <param name="RemainingSeconds">Segundos que le quedan al nivel actual; null si es el último (dura hasta que se termina la partida).</param>
/// <param name="NextChangeAt">Hora del siguiente cambio de nivel; null si está en pausa, terminada o en el último nivel.</param>
/// <param name="UpcomingChanges">Horas de todos los cambios de nivel que quedan, para construir la pista de audio.</param>
public record ClockState(
    int LevelIndex,
    double ElapsedSeconds,
    double? RemainingSeconds,
    bool IsPaused,
    DateTimeOffset? NextChangeAt,
    IReadOnlyList<DateTimeOffset> UpcomingChanges);

/// <summary>
/// Temporizador calculado: la partida guarda la hora de inicio, las pausas y los niveles,
/// y de ahí sale el nivel actual en cualquier momento. No hay ningún contador en memoria.
/// </summary>
public static class Clock
{
    public static double ActiveSeconds(Game game, DateTimeOffset now)
    {
        var end = game.FinishedAt is { } f && f < now ? f : now;
        var total = (end - game.StartedAt).TotalSeconds;
        foreach (var pause in game.Pauses)
        {
            var pauseEnd = pause.End ?? end;
            if (pauseEnd > end) pauseEnd = end;
            if (pauseEnd > pause.Start) total -= (pauseEnd - pause.Start).TotalSeconds;
        }
        return Math.Max(0, total);
    }

    public static ClockState State(Game game, DateTimeOffset now)
    {
        var elapsed = ActiveSeconds(game, now);
        var paused = game.Status == GameStatus.Paused || game.Pauses.Any(p => p.End is null);
        var finished = game.Status == GameStatus.Finished;

        if (game.Levels.Count == 0)
            return new ClockState(0, elapsed, null, paused, null, []);

        var levelStart = 0.0;
        var index = 0;
        for (; index < game.Levels.Count - 1; index++)
        {
            var length = game.Levels[index].Minutes * 60.0;
            if (elapsed < levelStart + length) break;
            levelStart += length;
        }

        var isLast = index == game.Levels.Count - 1;
        double? remaining = isLast ? null : levelStart + game.Levels[index].Minutes * 60.0 - elapsed;

        var upcoming = new List<DateTimeOffset>();
        if (!paused && !finished && remaining is not null)
        {
            var at = now.AddSeconds(remaining.Value);
            upcoming.Add(at);
            for (var i = index + 1; i < game.Levels.Count - 1; i++)
            {
                at = at.AddMinutes(game.Levels[i].Minutes);
                upcoming.Add(at);
            }
        }

        return new ClockState(index, elapsed, remaining, paused, upcoming.Count > 0 ? upcoming[0] : null, upcoming);
    }

    public static void ValidateLevels(IReadOnlyList<BlindLevel>? levels)
    {
        if (levels is null or { Count: 0 }) throw new DomainException("Hace falta al menos un nivel de ciegas.");
        if (levels.Count > 100) throw new DomainException("Como mucho 100 niveles.");
        foreach (var l in levels)
        {
            if (l.Minutes < 1 || l.Minutes > 240) throw new DomainException("Cada nivel debe durar entre 1 y 240 minutos.");
            if (l.Small < 0 || l.Big < 0 || l.Ante < 0) throw new DomainException("Las ciegas no pueden ser negativas.");
            if (l.Big > 1_000_000_000 || l.Ante > 1_000_000_000) throw new DomainException("Ciegas demasiado grandes.");
            if (l.Big > 0 && l.Small > l.Big) throw new DomainException("La ciega pequeña no puede ser mayor que la grande.");
        }
    }

    /// <summary>Genera niveles que escalan: cada nivel multiplica la ciega grande por el factor, redondeando a valores "bonitos".</summary>
    public static List<BlindLevel> Generate(long startBig, double factor, int minutes, int count, bool withAnte, int breakEvery, int breakMinutes)
    {
        if (startBig <= 0 || startBig > 1_000_000 || factor < 1 || factor > 10 || count < 1 || count > 60 || minutes < 1 || minutes > 240
            || breakEvery < 0 || breakMinutes < 0 || breakMinutes > 240)
            throw new DomainException("Parámetros de ciegas no válidos.");
        var levels = new List<BlindLevel>();
        var big = (double)startBig;
        long previousSmall = 0;
        for (var i = 0; i < count; i++)
        {
            // La ciega pequeña se redondea a un valor "de mesa" (25, 50, 75, 100, 150, 200...) y la grande es el doble.
            var small = NiceAtLeast(big / 2, previousSmall + 1);
            previousSmall = small;
            var b = small * 2;
            levels.Add(new BlindLevel { Small = small, Big = b, Ante = withAnte && i >= 3 ? NiceAtLeast(b / 10.0, 1) : 0, Minutes = minutes });
            if (breakEvery > 0 && (i + 1) % breakEvery == 0 && i < count - 1)
                levels.Add(new BlindLevel { Minutes = breakMinutes });
            big *= factor;
        }
        return levels;
    }

    private static readonly double[] Mantissas = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5, 8];

    /// <summary>El valor "bonito" más cercano a target que sea al menos min.</summary>
    private static long NiceAtLeast(double target, long min)
    {
        var candidates = new List<long>();
        for (var exp = 0; exp <= 9; exp++)
            foreach (var m in Mantissas)
            {
                var v = m * Math.Pow(10, exp);
                if (v == Math.Floor(v)) candidates.Add((long)v);
            }
        return candidates.Where(c => c >= min).OrderBy(c => Math.Abs(Math.Log(c) - Math.Log(Math.Max(1, target)))).First();
    }
}
