namespace Poker.Api.Domain;

/// <summary>Gastos e ingresos entre varios. Lógica pura.</summary>
public static class Expenses
{
    /// <summary>Se guarda solo el nombre; el dibujo y el texto los pone la web.</summary>
    public static readonly HashSet<string> Categories = ["food", "drinks", "groceries", "transport", "home", "trip", "fun", "poker", "gift", "health", "other"];
    public const long MaxCents = 100_000_000;
    /// <summary>En otra moneda un millón puede ser muy poco: el tope de verdad es el de los euros que salgan.</summary>
    public const long MaxForeignCents = 100_000_000_000;
    private const long MaxWeight = 100_000; // 1.000 porciones

    /// <summary>
    /// Reparte el total, en céntimos enteros que siempre suman el total. Los importes se escriben en la moneda del gasto: si no es el euro
    /// se convierten en proporción.
    /// </summary>
    /// <param name="written">El importe tal como se escribió, en su moneda.</param>
    public static List<ExpenseShare> Split(long totalCents, long written, SplitMode mode, IReadOnlyList<(Guid PersonId, long Weight)> people)
    {
        if (people.Count == 0) throw new DomainException("Elige entre quién se reparte.");
        if (people.Select(p => p.PersonId).Distinct().Count() != people.Count) throw new DomainException("Hay alguien repetido en el reparto.");
        if (mode != SplitMode.Equal && people.Any(p => p.Weight <= 0)) throw new DomainException("A cada persona le tiene que tocar algo: quita a quien no participe.");
        var sum = 0L;
        switch (mode)
        {
            case SplitMode.Equal:
                people = [.. people.Select(p => (p.PersonId, 100L))];
                break;
            case SplitMode.Parts:
                if (people.Any(p => p.Weight > MaxWeight)) throw new DomainException("Demasiadas porciones.");
                break;
            case SplitMode.Percent:
                if (people.Any(p => p.Weight > 10_000) || people.Sum(p => p.Weight) != 10_000) throw new DomainException("Los porcentajes deben sumar 100 %.");
                break;
            case SplitMode.Amounts:
                foreach (var p in people) sum = Math.Min(long.MaxValue / 2, sum + Math.Min(p.Weight, long.MaxValue / 4));
                if (sum != written) throw new DomainException("Los importes no suman el total del gasto.");
                break;
            default:
                throw new DomainException("Reparto desconocido.");
        }
        var cents = Payouts.Split(totalCents, [.. people.Select(p => p.Weight)]);
        return [.. people.Select((p, i) => new ExpenseShare(p.PersonId, p.Weight, cents[i]))];
    }

    /// <summary>
    /// Lo que mueve en el saldo de cada uno: a quien pagó le deben el total menos su parte y los demás deben la suya. En un ingreso, al revés.
    /// Salen todos los que participan, aunque queden a cero.
    /// </summary>
    public static Dictionary<Guid, long> Net(MovementType type, Guid paidBy, long totalCents, IEnumerable<ExpenseShare> shares)
    {
        var sign = type == MovementType.Income ? -1 : 1;
        var net = shares.ToDictionary(s => s.PersonId, s => -sign * s.AmountCents);
        net[paidBy] = net.GetValueOrDefault(paidBy) + sign * totalCents;
        return net;
    }

    public static long ToEuros(long written, decimal rate) => (long)Math.Round(written * rate, MidpointRounding.AwayFromZero);
}
