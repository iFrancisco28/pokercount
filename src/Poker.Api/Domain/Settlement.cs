namespace Poker.Api.Domain;

public record Transfer(Guid FromPersonId, Guid ToPersonId, long AmountCents);

/// <summary>Saldos y reembolsos sugeridos. Lógica pura, sin base de datos, para probarla fácil.</summary>
public static class Settlement
{
    /// <summary>Saldo de cada persona: suma de sus líneas. Positivo = le deben.</summary>
    public static Dictionary<Guid, long> Balances(IEnumerable<Guid> people, IEnumerable<MovementLine> lines)
    {
        var result = people.Distinct().ToDictionary(p => p, _ => 0L);
        foreach (var line in lines)
        {
            result[line.PersonId] = result.GetValueOrDefault(line.PersonId) + line.AmountCents;
        }
        return result;
    }

    /// <summary>Lo mínimo que deja mandar Bizum: 0,50 €.</summary>
    public const long MinTransferCents = 50;

    /// <summary>
    /// Pagos sugeridos para dejarlo todo a cero, como mucho n-1. Se evitan los que Bizum no deja hacer y, a igualdad, se hacen los menos posibles.
    /// Quien tiene prioridad queda a cero con un solo pago y sale el primero, aunque el resto tenga que hacer alguno más.
    /// </summary>
    public static List<Transfer> SuggestTransfers(IReadOnlyDictionary<Guid, long> balances, Guid? priority = null)
    {
        if (balances.Values.Sum() != 0)
            throw new InvalidOperationException("Los saldos no suman 0.");

        if (priority is not { } first || balances.GetValueOrDefault(first) is var amount && amount == 0) return Plan(balances);
        // Su saldo entero va a (o viene de) una sola persona, la que deje el resto más fácil.
        return Best(Others(balances, first).Select(other =>
        {
            var rest = new Dictionary<Guid, long>(balances) { [first] = 0 };
            rest[other] += amount;
            return (List<Transfer>)[Pay(first, other, amount), .. Plan(rest)];
        }));
    }

    /// <summary>El reparto voraz, sin los pagos que Bizum no deja hacer.</summary>
    private static List<Transfer> Plan(IReadOnlyDictionary<Guid, long> balances) => WithoutSmall(Greedy(balances));

    /// <summary>
    /// Junta cada pago demasiado pequeño con otro de los mismos: si X paga 3 € a Ana y Berto le paga 0,20 €, X paga 3 € a Berto y Berto 3,20 € a Ana.
    /// Son los mismos pagos y nadie carga con todos. Solo si ese par no tiene más pagos hace falta uno más. Si todos son pequeños no hay remedio.
    /// </summary>
    private static List<Transfer> WithoutSmall(List<Transfer> plan)
    {
        while (plan.Any(IsSmall) && plan.Any(t => !IsSmall(t)))
        {
            var better = Best(from small in plan where IsSmall(small) from big in plan where !IsSmall(big) select Join(plan, small, big));
            if (better.Count(IsSmall) >= plan.Count(IsSmall)) break;
            plan = better;
        }
        return plan;
    }

    private static bool IsSmall(Transfer t) => t.AmountCents < MinTransferCents;

    private static List<Transfer> Join(List<Transfer> plan, Transfer small, Transfer big)
    {
        var (from, to, amount) = (small.FromPersonId, small.ToPersonId, big.AmountCents);
        return Tidy([.. plan.Where(t => t != small && t != big), new(from, to, amount + small.AmountCents), new(big.FromPersonId, from, amount), new(to, big.ToPersonId, amount)]);
    }

    /// <summary>Deja un solo pago por pareja: los de ida y los de vuelta se descuentan.</summary>
    private static List<Transfer> Tidy(IEnumerable<Transfer> transfers) => transfers
        .Where(t => t.FromPersonId != t.ToPersonId)
        .GroupBy(t => t.FromPersonId.CompareTo(t.ToPersonId) < 0 ? (A: t.FromPersonId, B: t.ToPersonId) : (A: t.ToPersonId, B: t.FromPersonId))
        .Select(g => (g.Key, Net: g.Sum(t => t.FromPersonId == g.Key.A ? t.AmountCents : -t.AmountCents)))
        .Where(x => x.Net != 0)
        .Select(x => x.Net > 0 ? new Transfer(x.Key.A, x.Key.B, x.Net) : new Transfer(x.Key.B, x.Key.A, -x.Net)).ToList();

    private static IEnumerable<Guid> Others(IReadOnlyDictionary<Guid, long> balances, Guid? except) =>
        balances.Where(b => b.Value != 0 && b.Key != except).Select(b => b.Key).Order();

    /// <summary>Deja a cero a la persona: si debe, paga; si le deben, cobra.</summary>
    private static Transfer Pay(Guid person, Guid other, long balance) =>
        balance < 0 ? new Transfer(person, other, -balance) : new Transfer(other, person, balance);

    /// <summary>Primero, los menos pagos imposibles por Bizum; después, los menos pagos; después, que nadie cargue con muchos; después, mover el menos dinero.</summary>
    private static List<Transfer> Best(IEnumerable<List<Transfer>> plans) =>
        plans.MinBy(p => (p.Count(IsSmall), p.Count,
            p.SelectMany(t => new[] { t.FromPersonId, t.ToPersonId }).CountBy(x => x).Select(x => x.Value).DefaultIfEmpty().Max(), p.Sum(t => t.AmountCents)))!;

    /// <summary>El que más debe paga al que más le deben, hasta que no queda nada.</summary>
    private static List<Transfer> Greedy(IReadOnlyDictionary<Guid, long> balances)
    {
        var debtors = new PriorityQueue<Guid, long>();   // menor (más negativo) primero
        var creditors = new PriorityQueue<Guid, long>(); // mayor primero (prioridad negada)
        var remaining = new Dictionary<Guid, long>(balances);
        foreach (var (person, balance) in balances.OrderBy(b => b.Key))
        {
            if (balance < 0) debtors.Enqueue(person, balance);
            else if (balance > 0) creditors.Enqueue(person, -balance);
        }

        var transfers = new List<Transfer>();
        while (debtors.Count > 0 && creditors.Count > 0)
        {
            var debtor = debtors.Dequeue();
            var creditor = creditors.Dequeue();
            var amount = Math.Min(-remaining[debtor], remaining[creditor]);
            transfers.Add(new Transfer(debtor, creditor, amount));
            remaining[debtor] += amount;
            remaining[creditor] -= amount;
            if (remaining[debtor] < 0) debtors.Enqueue(debtor, remaining[debtor]);
            if (remaining[creditor] > 0) creditors.Enqueue(creditor, -remaining[creditor]);
        }
        return transfers;
    }
}
