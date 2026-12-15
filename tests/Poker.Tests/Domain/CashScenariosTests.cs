using Poker.Api.Domain;

namespace Poker.Tests.Domain;

/// <summary>Partidas cash con stacks, buy-ins y rebuys distintos: cada uno cobra sus fichas a su valor y todo suma 0.</summary>
public class CashScenariosTests
{
    private static Game Cash(long buyIn, long rebuy, List<ChipColor> chips, int players)
    {
        var g = new Game { Name = "Cash", PayoutMode = PayoutMode.Cash, BuyInCents = buyIn, RebuyCents = rebuy, Chips = chips };
        for (var i = 0; i < players; i++) g.Players.Add(new GamePlayer { PersonId = Guid.Parse($"00000000-0000-0000-0000-{i + 1:D12}") });
        return g;
    }

    private static List<ChipColor> Stack(params (string Color, long Value, int Count)[] chips) =>
        chips.Select(c => new ChipColor { Color = c.Color, Value = c.Value, CountPerPlayer = c.Count }).ToList();

    private static readonly List<ChipColor> Estandar = Stack(("blanca", 25, 12), ("roja", 50, 14), ("verde", 100, 10), ("azul", 500, 4), ("negra", 1000, 1)); // 5000
    private static readonly List<ChipColor> Pequeño = Stack(("blanca", 5, 20), ("roja", 25, 8), ("verde", 100, 3));   // 600
    private static readonly List<ChipColor> Raro = Stack(("blanca", 1, 7), ("roja", 3, 11), ("azul", 7, 13));          // 131

    [Fact]
    public void Estandar_5000_puntos_a_10_euros()
    {
        var g = Cash(1000, 1000, Estandar, 3);
        Assert.Equal(5000, g.StartingStack);
        Assert.Equal(0.2m, Payouts.ChipValueCents(g)); // 1.000 puntos = 2 €
        g.Players[2].Rebuys = 2;                       // 30 € y 15.000 puntos
        Assert.Equal(25000, Payouts.ExpectedChips(g));
        g.Players[0].FinalChips = 12500; g.Players[1].FinalChips = 0; g.Players[2].FinalChips = 12500;
        var r = Payouts.Calculate(g).ToDictionary(x => x.PersonId);
        Assert.Equal(2500, r[g.Players[0].PersonId].PayoutCents);
        Assert.Equal(1500, r[g.Players[0].PersonId].NetCents);
        Assert.Equal(-1000, r[g.Players[1].PersonId].NetCents);
        Assert.Equal(-500, r[g.Players[2].PersonId].NetCents);
    }

    [Fact]
    public void Rebuy_a_mitad_de_precio_da_medio_stack()
    {
        var g = Cash(1000, 500, Estandar, 2);
        Assert.Equal(2500, Payouts.RebuyChips(g));
        g.Players[0].Rebuys = 1;
        Assert.Equal(12500, Payouts.ExpectedChips(g));
        g.Players[0].FinalChips = 2500; g.Players[1].FinalChips = 10000;
        var r = Payouts.Calculate(g).ToDictionary(x => x.PersonId);
        Assert.Equal(500, r[g.Players[0].PersonId].PayoutCents);   // 2.500 puntos = 5 €
        Assert.Equal(2000, r[g.Players[1].PersonId].PayoutCents);  // 10.000 puntos = 20 €
    }

    [Fact]
    public void Stack_pequeño_y_buy_in_de_5_euros()
    {
        var g = Cash(500, 500, Pequeño, 4);
        Assert.Equal(600, g.StartingStack);
        g.Players[0].FinalChips = 1200; g.Players[1].FinalChips = 600; g.Players[2].FinalChips = 450; g.Players[3].FinalChips = 150;
        var r = Payouts.Calculate(g).ToDictionary(x => x.PersonId);
        Assert.Equal(1000, r[g.Players[0].PersonId].PayoutCents);
        Assert.Equal(500, r[g.Players[1].PersonId].PayoutCents);
        Assert.Equal(375, r[g.Players[2].PersonId].PayoutCents);
        Assert.Equal(125, r[g.Players[3].PersonId].PayoutCents);
    }

    [Fact]
    public void Valores_que_no_dan_céntimos_exactos_se_redondean_sin_perder_nada()
    {
        // 131 puntos por 10 €: cada punto vale 7,63... céntimos.
        var g = Cash(1000, 1000, Raro, 3);
        g.Players[1].Rebuys = 1;
        Assert.Equal(524, Payouts.ExpectedChips(g));
        g.Players[0].FinalChips = 100; g.Players[1].FinalChips = 300; g.Players[2].FinalChips = 124;
        var results = Payouts.Calculate(g);
        Assert.Equal(Payouts.Pot(g), results.Sum(x => x.PayoutCents));
        Assert.Equal(0, results.Sum(x => x.NetCents));
        foreach (var (res, chips) in results.Zip(g.Players.OrderBy(p => p.PersonId).Select(p => p.FinalChips!.Value)))
            Assert.InRange(res.PayoutCents - chips * Payouts.ChipValueCents(g), -1m, 1m);
    }

    /// <summary>Muchas partidas generadas: el reparto siempre suma 0 y cada uno cobra sus fichas a su valor (±1 céntimo).</summary>
    [Theory]
    [InlineData(1)] [InlineData(2)] [InlineData(3)] [InlineData(4)] [InlineData(5)] [InlineData(6)] [InlineData(7)] [InlineData(8)]
    public void Partidas_al_azar_cuadran(int seed)
    {
        var rnd = new Random(seed);
        var stacks = new[] { Estandar, Pequeño, Raro, Stack(("roja", 50, 20), ("verde", 250, 4)) };
        for (var n = 0; n < 200; n++)
        {
            var buyIn = new long[] { 500, 1000, 1500, 2000, 2500, 5000 }[rnd.Next(6)];
            var rebuy = new long[] { 0, buyIn / 2, buyIn, buyIn * 2 }[rnd.Next(4)];
            var g = Cash(buyIn, rebuy, stacks[rnd.Next(stacks.Length)], rnd.Next(2, 10));
            // Si el rebuy no da puntos enteros, sus fichas se redondean: el bote sigue cuadrando (todo suma 0),
            // pero el redondeo se reparte entre todos. Aquí solo se comprueba el caso exacto; el otro va aparte.
            var exact = Payouts.RebuyChipsAreExact(g);
            foreach (var p in g.Players) p.Rebuys = rebuy > 0 ? rnd.Next(0, 4) : 0;

            // Reparte las fichas en juego al azar entre los jugadores.
            var remaining = Payouts.ExpectedChips(g);
            for (var i = 0; i < g.Players.Count; i++)
            {
                var chips = i == g.Players.Count - 1 ? remaining : rnd.NextInt64(0, remaining + 1);
                g.Players[i].FinalChips = chips;
                remaining -= chips;
            }

            var results = Payouts.Calculate(g);
            Assert.Equal(0, results.Sum(x => x.NetCents));
            Assert.Equal(Payouts.Pot(g), results.Sum(x => x.PayoutCents));
            if (!exact) continue;
            var value = Payouts.ChipValueCents(g);
            foreach (var (res, player) in results.Zip(g.Players.OrderBy(p => p.PersonId)))
                Assert.InRange(res.PayoutCents - player.FinalChips!.Value * value, -1m, 1m);
        }
    }

    [Fact]
    public void Rebuy_que_no_da_puntos_enteros_se_redondea_y_el_bote_sigue_cuadrando()
    {
        var g = Cash(1000, 500, Raro, 2); // 131 puntos por 10 €: un rebuy de 5 € daría 65,5 puntos
        Assert.False(Payouts.RebuyChipsAreExact(g));
        Assert.Equal(66, Payouts.RebuyChips(g));
        g.Players[0].Rebuys = 1;
        g.Players[0].FinalChips = 100; g.Players[1].FinalChips = Payouts.ExpectedChips(g) - 100;
        var results = Payouts.Calculate(g);
        Assert.Equal(0, results.Sum(x => x.NetCents));
        Assert.Equal(2500, results.Sum(x => x.PayoutCents));
    }
}
