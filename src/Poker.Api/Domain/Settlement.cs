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

    /// <summary>El reparto voraz o, si deja pagos demasiado pequeños, el mejor con una persona que haga de caja.</summary>
    private static List<Transfer> Plan(IReadOnlyDictionary<Guid, long> balances) =>
        Best(Others(balances, null).Select(hub => Others(balances, hub).Select(p => Pay(p, hub, balances[p]))
            .OrderBy(t => t.ToPersonId != hub).ToList()).Prepend(Greedy(balances)));

    private static IEnumerable<Guid> Others(IReadOnlyDictionary<Guid, long> balances, Guid? except) =>
        balances.Where(b => b.Value != 0 && b.Key != except).Select(b => b.Key).Order();

    /// <summary>Deja a cero a la persona: si debe, paga; si le deben, cobra.</summary>
    private static Transfer Pay(Guid person, Guid other, long balance) =>
        balance < 0 ? new Transfer(person, other, -balance) : new Transfer(other, person, balance);

    /// <summary>Primero, los menos pagos imposibles por Bizum; después, los menos pagos; después, mover el menos dinero.</summary>
    private static List<Transfer> Best(IEnumerable<List<Transfer>> plans) =>
        plans.MinBy(p => (p.Count(t => t.AmountCents < MinTransferCents), p.Count, p.Sum(t => t.AmountCents)))!;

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
