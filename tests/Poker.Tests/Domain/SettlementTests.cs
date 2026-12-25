using Poker.Api.Domain;

namespace Poker.Tests.Domain;

public class SettlementTests
{
    private static readonly Guid A = Guid.Parse("00000000-0000-0000-0000-00000000000a");
    private static readonly Guid B = Guid.Parse("00000000-0000-0000-0000-00000000000b");
    private static readonly Guid C = Guid.Parse("00000000-0000-0000-0000-00000000000c");
    private static readonly Guid D = Guid.Parse("00000000-0000-0000-0000-00000000000d");

    private static MovementLine L(Guid p, long cents) => new() { PersonId = p, AmountCents = cents };

    [Fact]
    public void Balances_suman_las_lineas_de_cada_persona_e_incluyen_a_quien_no_tiene()
    {
        var balances = Settlement.Balances([A, B, C], [L(A, -500), L(B, 500), L(A, 200), L(B, -200)]);
        Assert.Equal(-300, balances[A]);
        Assert.Equal(300, balances[B]);
        Assert.Equal(0, balances[C]);
    }

    [Fact]
    public void Sin_saldos_no_hay_pagos() =>
        Assert.Empty(Settlement.SuggestTransfers(new Dictionary<Guid, long> { [A] = 0, [B] = 0 }));

    [Fact]
    public void Un_deudor_y_un_acreedor_dan_un_pago()
    {
        var t = Settlement.SuggestTransfers(new Dictionary<Guid, long> { [A] = -1000, [B] = 1000 });
        Assert.Equal([new Transfer(A, B, 1000)], t);
    }

    [Fact]
    public void Los_pagos_dejan_todo_a_cero_con_como_mucho_n_menos_1_pagos()
    {
        var balances = new Dictionary<Guid, long> { [A] = -2500, [B] = -500, [C] = 1000, [D] = 2000 };
        var transfers = Settlement.SuggestTransfers(balances);
        Assert.True(transfers.Count <= 3);
        var after = new Dictionary<Guid, long>(balances);
        foreach (var t in transfers)
        {
            Assert.True(t.AmountCents > 0);
            after[t.FromPersonId] += t.AmountCents;
            after[t.ToPersonId] -= t.AmountCents;
        }
        Assert.All(after.Values, v => Assert.Equal(0, v));
    }

    [Fact]
    public void Quien_tiene_prioridad_queda_a_cero_con_un_solo_pago()
    {
        var balances = new Dictionary<Guid, long> { [A] = -1000, [B] = 600, [C] = 400 };
        Assert.Equal(2, Settlement.SuggestTransfers(balances).Count(t => t.FromPersonId == A));
        // Ana paga todo a Berto y Berto le pasa su parte a Carla.
        Assert.Equal([new Transfer(A, B, 1000), new Transfer(B, C, 400)], Settlement.SuggestTransfers(balances, A));
        // También si es a ella a quien le deben.
        Assert.Equal([new Transfer(B, A, 1000), new Transfer(C, B, 400)],
            Settlement.SuggestTransfers(balances.ToDictionary(b => b.Key, b => -b.Value), A));
        // Si ya está a cero, o no está, no cambia nada.
        Assert.Equal(Settlement.SuggestTransfers(balances), Settlement.SuggestTransfers(balances, D));
    }

    [Fact]
    public void Se_evitan_los_pagos_que_bizum_no_deja_hacer()
    {
        // Lo directo dejaría un pago de 10 céntimos; pasando por una persona, todos llegan a 0,50.
        var transfers = Settlement.SuggestTransfers(new Dictionary<Guid, long> { [A] = -520, [B] = -500, [C] = 510, [D] = 510 });
        Assert.All(transfers, t => Assert.True(t.AmountCents >= Settlement.MinTransferCents));
        Assert.Equal(3, transfers.Count);
    }

    [Fact]
    public void Por_evitar_un_pago_pequeño_nadie_acaba_haciendo_de_caja()
    {
        // Nueve personas y dos con menos de 0,50: uno que debe 0,48 llegaba a hacer 7 pagos.
        var balances = new long[] { -286, 285, 167, -50, 40, -166, -48, 58 }.ToDictionary(_ => Guid.NewGuid(), b => b);
        var transfers = Settlement.SuggestTransfers(balances);
        Assert.All(transfers, t => Assert.True(t.AmountCents >= Settlement.MinTransferCents));
        Assert.True(transfers.Count <= 7);
        Assert.Equal(transfers.Count, transfers.Select(t => t.FromPersonId.CompareTo(t.ToPersonId) < 0 ? (t.FromPersonId, t.ToPersonId) : (t.ToPersonId, t.FromPersonId)).Distinct().Count());
        Assert.All(balances.Keys, p => Assert.True(transfers.Count(t => t.FromPersonId == p || t.ToPersonId == p) <= 3));
    }

    [Fact]
    public void Con_saldos_al_azar_siempre_cuadra_y_solo_es_pequeño_lo_que_no_tiene_remedio()
    {
        for (var seed = 0; seed < 500; seed++)
        {
            var random = new Random(seed);
            var people = Enumerable.Range(0, random.Next(2, 12)).Select(_ => Guid.NewGuid()).ToList();
            var balances = people.ToDictionary(p => p, _ => (long)random.Next(-900, 900));
            balances[people[0]] -= balances.Values.Sum();
            var first = people[random.Next(people.Count)];

            var transfers = Settlement.SuggestTransfers(balances, first);

            var after = new Dictionary<Guid, long>(balances);
            foreach (var t in transfers) { after[t.FromPersonId] += t.AmountCents; after[t.ToPersonId] -= t.AmountCents; Assert.True(t.AmountCents > 0); }
            Assert.All(after.Values, v => Assert.Equal(0, v));
            Assert.Equal(balances[first] == 0 ? 0 : 1, transfers.Count(t => t.FromPersonId == first || t.ToPersonId == first));
            Assert.True(transfers.Count <= people.Count);
            // Aparte del de quien tiene prioridad (su saldo es el que es), o no queda ninguno pequeño o lo son todos.
            var rest = transfers.Where(t => t.FromPersonId != first && t.ToPersonId != first).ToList();
            Assert.True(rest.All(t => t.AmountCents >= Settlement.MinTransferCents) || rest.All(t => t.AmountCents < Settlement.MinTransferCents));
        }
    }

    [Fact]
    public void Saldos_que_no_suman_cero_son_un_error() =>
        Assert.Throws<InvalidOperationException>(() => Settlement.SuggestTransfers(new Dictionary<Guid, long> { [A] = 5 }));
}
