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

    /// <summary>
    /// Pagos sugeridos para dejarlo todo a cero. Algoritmo voraz: el que más debe paga al que más le deben.
    /// Da como mucho n-1 pagos, que en la práctica es el mínimo o casi.
    /// </summary>
    public static List<Transfer> SuggestTransfers(IReadOnlyDictionary<Guid, long> balances)
    {
        if (balances.Values.Sum() != 0)
            throw new InvalidOperationException("Los saldos no suman 0.");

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
