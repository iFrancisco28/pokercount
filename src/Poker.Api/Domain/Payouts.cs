namespace Poker.Api.Domain;

public class DomainException(string message) : Exception(message);

public record PlayerResult(Guid PersonId, int? Position, long PaidInCents, long PayoutCents)
{
    public long NetCents => PayoutCents - PaidInCents;
}

/// <summary>Reparto de premios de una partida. Lógica pura.</summary>
public static class Payouts
{
    public static long PaidIn(Game game, GamePlayer p) => game.BuyInCents + p.Rebuys * game.RebuyCents;

    public static long Pot(Game game) => game.Players.Sum(p => PaidIn(game, p));

    /// <summary>
    /// Posiciones finales: los que siguen en juego van primero (empatados si hay más de uno),
    /// después los eliminados, del último en irse al primero.
    /// </summary>
    public static Dictionary<Guid, int?> Positions(Game game)
    {
        var stillIn = game.Players.Where(p => p.OutOrder is null).ToList();
        var result = game.Players.ToDictionary(p => p.PersonId, _ => (int?)null);
        if (stillIn.Count == 1) result[stillIn[0].PersonId] = 1;
        var next = stillIn.Count + 1;
        foreach (var p in game.Players.Where(p => p.OutOrder is not null).OrderByDescending(p => p.OutOrder))
            result[p.PersonId] = next++;
        return result;
    }

    public static List<PlayerResult> Calculate(Game game)
    {
        if (game.Players.Count == 0) throw new DomainException("La partida no tiene jugadores.");
        var pot = Pot(game);
        var positions = Positions(game);
        var players = game.Players.OrderBy(p => p.PersonId).ToList();
        long[] payouts;

        switch (game.PayoutMode)
        {
            case PayoutMode.WinnerTakesAll:
                payouts = TournamentPayouts(players, positions, [100], pot);
                break;
            case PayoutMode.TopPercent:
                ValidatePercents(game.PrizePercents);
                payouts = TournamentPayouts(players, positions, game.PrizePercents, pot);
                break;
            case PayoutMode.Cash:
                var missing = players.Where(p => p.FinalChips is null).ToList();
                if (missing.Count > 0)
                    throw new DomainException($"Faltan las fichas finales de {missing.Count} jugador(es).");
                var chips = players.Select(p => p.FinalChips!.Value).ToArray();
                if (chips.Any(c => c < 0)) throw new DomainException("Las fichas no pueden ser negativas.");
                if (chips.Sum() == 0) throw new DomainException("No hay fichas en la mesa.");
                // Cada ficha vale buy-in ÷ stack inicial, también las de los rebuys. Si el recuento cuadra con las fichas
                // en juego, cada uno cobra exactamente sus fichas a ese valor (Split solo reparte los céntimos sueltos).
                if (!ChipsMatch(game, chips.Sum()) && !game.AcceptChipMismatch)
                    throw new DomainException(MismatchMessage(game, chips.Sum()));
                // Recuento aceptado aunque no cuadre: se reparte el bote en proporción para que el tricount sume 0.
                payouts = Split(pot, chips);
                break;
            default:
                throw new DomainException("Modo de reparto desconocido.");
        }

        return players.Select((p, i) => new PlayerResult(p.PersonId, positions[p.PersonId], PaidIn(game, p), payouts[i])).ToList();
    }

    /// <summary>Céntimos que vale una ficha: buy-in ÷ stack inicial. No cambia con los rebuys.</summary>
    public static decimal ChipValueCents(Game game) => game.StartingStack > 0 ? (decimal)game.BuyInCents / game.StartingStack : 0;

    /// <summary>Fichas que da un rebuy: su precio al valor de la ficha.</summary>
    public static long RebuyChips(Game game) =>
        game.BuyInCents > 0 ? (long)Math.Round((decimal)game.RebuyCents * game.StartingStack / game.BuyInCents) : 0;

    /// <summary>¿El precio del rebuy da un número entero de puntos? Si no, se redondea y el redondeo se reparte al cerrar.</summary>
    public static bool RebuyChipsAreExact(Game game) =>
        game.BuyInCents <= 0 || game.RebuyCents * game.StartingStack % game.BuyInCents == 0;

    /// <summary>Fichas que deberían quedar en la mesa: todo lo pagado al valor de la ficha.</summary>
    public static long ExpectedChips(Game game) => game.Players.Sum(p => game.StartingStack + p.Rebuys * RebuyChips(game));

    public static bool ChipsMatch(Game game, long counted) => counted == ExpectedChips(game);

    public static string MismatchMessage(Game game, long counted)
    {
        var diff = counted - ExpectedChips(game);
        var euros = Math.Abs(diff) * ChipValueCents(game) / 100m;
        return $"Las fichas no cuadran: hay {counted} y deberían ser {ExpectedChips(game)} " +
               $"({(diff > 0 ? "sobran" : "faltan")} {Math.Abs(diff)}, {euros:0.00} €). Revisa el recuento o ciérrala igualmente.";
    }

    public static void ValidatePercents(IReadOnlyList<int> percents)
    {
        if (percents.Count == 0) throw new DomainException("Indica al menos un puesto premiado.");
        if (percents.Count > 50) throw new DomainException("Como mucho 50 puestos premiados.");
        if (percents.Any(p => p is <= 0 or > 100)) throw new DomainException("Cada porcentaje debe estar entre 1 y 100.");
        if (percents.Sum() != 100) throw new DomainException("Los porcentajes deben sumar 100 %.");
    }

    private static long[] TournamentPayouts(List<GamePlayer> players, Dictionary<Guid, int?> positions, IReadOnlyList<int> percents, long pot)
    {
        var stillIn = players.Count(p => p.OutOrder is null);
        if (stillIn != 1)
            throw new DomainException(stillIn == 0
                ? "Nadie sigue en juego: vuelve a meter al ganador."
                : $"Quedan {stillIn} jugadores en juego: elimina a todos menos al ganador.");

        // Si hay menos jugadores que puestos premiados, los porcentajes sobrantes se reparten entre los que hay.
        var paid = percents.Take(players.Count).ToArray();
        var weights = players.Select(p =>
        {
            var pos = positions[p.PersonId]!.Value;
            return pos <= paid.Length ? (long)paid[pos - 1] : 0L;
        }).ToArray();
        return Split(pot, weights);
    }

    /// <summary>Reparte un total en proporción a unos pesos, en céntimos enteros, por el método del mayor resto.</summary>
    public static long[] Split(long total, IReadOnlyList<long> weights)
    {
        var sum = weights.Sum();
        if (sum <= 0) throw new DomainException("No hay nada entre lo que repartir.");
        var result = new long[weights.Count];
        var remainders = new (decimal Fraction, int Index)[weights.Count];
        long assigned = 0;
        for (var i = 0; i < weights.Count; i++)
        {
            var exact = (decimal)total * weights[i] / sum;
            result[i] = (long)Math.Floor(exact);
            remainders[i] = (exact - result[i], i);
            assigned += result[i];
        }
        foreach (var (_, index) in remainders.OrderByDescending(r => r.Fraction).ThenBy(r => r.Index).Take((int)(total - assigned)))
            result[index]++;
        return result;
    }
}
