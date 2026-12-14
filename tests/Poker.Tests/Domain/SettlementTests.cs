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
    public void Saldos_que_no_suman_cero_son_un_error() =>
        Assert.Throws<InvalidOperationException>(() => Settlement.SuggestTransfers(new Dictionary<Guid, long> { [A] = 5 }));
}
