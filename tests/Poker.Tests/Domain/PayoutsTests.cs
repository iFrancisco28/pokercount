using Poker.Api.Domain;

namespace Poker.Tests.Domain;

public class PayoutsTests
{
    private static Game NewGame(PayoutMode mode, int players, long buyIn = 1000, long rebuy = 1000, List<int>? percents = null)
    {
        var game = new Game
        {
            Name = "Test",
            PayoutMode = mode,
            BuyInCents = buyIn,
            RebuyCents = rebuy,
            PrizePercents = percents ?? [],
            Chips = [new ChipColor { Color = "blanco", Value = 25, CountPerPlayer = 20 }, new ChipColor { Color = "rojo", Value = 100, CountPerPlayer = 5 }],
            Levels = [new BlindLevel { Small = 25, Big = 50, Minutes = 15 }],
        };
        for (var i = 0; i < players; i++)
            game.Players.Add(new GamePlayer { PersonId = Guid.Parse($"00000000-0000-0000-0000-{i + 1:D12}") });
        return game;
    }

    private static void Eliminate(Game g, params int[] indexes)
    {
        foreach (var i in indexes) GameRules.Out(g, g.Players[i], null);
    }

    [Fact]
    public void El_stack_inicial_se_calcula_de_las_fichas() =>
        Assert.Equal(25 * 20 + 100 * 5, NewGame(PayoutMode.Cash, 2).StartingStack);

    [Fact]
    public void Todo_para_el_ganador()
    {
        var g = NewGame(PayoutMode.WinnerTakesAll, 3);
        g.Players[1].Rebuys = 2;
        Eliminate(g, 0, 1);
        var r = Payouts.Calculate(g).ToDictionary(x => x.PersonId);
        var winner = g.Players[2].PersonId;
        Assert.Equal(5000, r[winner].PayoutCents);
        Assert.Equal(4000, r[winner].NetCents);
        Assert.Equal(1, r[winner].Position);
        Assert.Equal(2, r[g.Players[1].PersonId].Position);
        Assert.Equal(3, r[g.Players[0].PersonId].Position);
        Assert.Equal(-3000, r[g.Players[1].PersonId].NetCents);
        Assert.Equal(0, r.Values.Sum(x => x.NetCents));
    }

    [Fact]
    public void Tops_con_porcentaje_y_redondeo_sin_perder_centimos()
    {
        var g = NewGame(PayoutMode.TopPercent, 3, buyIn: 1001, percents: [60, 30, 10]);
        Eliminate(g, 2, 0);
        var r = Payouts.Calculate(g).ToDictionary(x => x.PersonId);
        Assert.Equal(3003, r.Values.Sum(x => x.PayoutCents));
        Assert.Equal(1802, r[g.Players[1].PersonId].PayoutCents); // 1801,8 → recibe el céntimo sobrante
        Assert.Equal(901, r[g.Players[0].PersonId].PayoutCents);
        Assert.Equal(300, r[g.Players[2].PersonId].PayoutCents);
    }

    [Fact]
    public void Con_menos_jugadores_que_puestos_se_reparte_entre_los_que_hay()
    {
        var g = NewGame(PayoutMode.TopPercent, 2, percents: [50, 30, 20]);
        Eliminate(g, 0);
        var r = Payouts.Calculate(g).ToDictionary(x => x.PersonId);
        Assert.Equal(1250, r[g.Players[1].PersonId].PayoutCents); // 50/80 de 2000
        Assert.Equal(750, r[g.Players[0].PersonId].PayoutCents);
    }

    [Theory]
    [InlineData(new[] { 50, 40 })]
    [InlineData(new[] { 100, 0 })]
    [InlineData(new int[0])]
    public void Los_porcentajes_deben_sumar_100(int[] percents) =>
        Assert.Throws<DomainException>(() => Payouts.ValidatePercents(percents));

    [Fact]
    public void En_torneo_no_se_cierra_con_varios_en_juego()
    {
        var g = NewGame(PayoutMode.WinnerTakesAll, 3);
        Eliminate(g, 0);
        var ex = Assert.Throws<DomainException>(() => Payouts.Calculate(g));
        Assert.Contains("Quedan 2", ex.Message);
    }

    [Fact]
    public void Cash_proporcional_a_las_fichas()
    {
        var g = NewGame(PayoutMode.Cash, 3); // stack 1000 fichas = 10 €
        g.Players[0].FinalChips = 0;
        g.Players[1].FinalChips = 1500;
        g.Players[2].FinalChips = 1500;
        var r = Payouts.Calculate(g).ToDictionary(x => x.PersonId);
        Assert.Equal(-1000, r[g.Players[0].PersonId].NetCents);
        Assert.Equal(500, r[g.Players[1].PersonId].NetCents);
        Assert.Equal(1500, r[g.Players[2].PersonId].PayoutCents);
    }

    [Fact]
    public void Cash_si_no_cuadra_el_recuento_no_se_cierra_sin_aceptarlo()
    {
        var g = NewGame(PayoutMode.Cash, 3);
        g.Players[0].FinalChips = 333;
        g.Players[1].FinalChips = 333;
        g.Players[2].FinalChips = 333;
        var ex = Assert.Throws<DomainException>(() => Payouts.Calculate(g));
        Assert.Contains("faltan 2001", ex.Message);
        Assert.Throws<DomainException>(() => GameRules.Finish(g, null, DateTimeOffset.UtcNow));
        Assert.Equal(GameStatus.Running, g.Status);

        // Aceptándolo, se reparte en proporción y el bote cuadra.
        GameRules.Finish(g, null, DateTimeOffset.UtcNow, acceptChipMismatch: true);
        var r = Payouts.Calculate(g);
        Assert.Equal(3000, r.Sum(x => x.PayoutCents));
        Assert.Equal(0, r.Sum(x => x.NetCents));
    }

    [Fact]
    public void Cash_cada_ficha_vale_lo_mismo_aunque_haya_rebuys_mas_baratos()
    {
        var g = NewGame(PayoutMode.Cash, 2, buyIn: 1000, rebuy: 500); // stack 1000 fichas → 1 céntimo por ficha
        Assert.Equal(1m, Payouts.ChipValueCents(g));
        Assert.Equal(500, Payouts.RebuyChips(g));
        g.Players[0].Rebuys = 1;
        Assert.Equal(2500, Payouts.ExpectedChips(g));
        g.Players[0].FinalChips = 300;
        g.Players[1].FinalChips = 2200;
        var r = Payouts.Calculate(g).ToDictionary(x => x.PersonId);
        Assert.Equal(300, r[g.Players[0].PersonId].PayoutCents);  // 300 fichas × 1 céntimo
        Assert.Equal(-1200, r[g.Players[0].PersonId].NetCents);   // puso 15 €
        Assert.Equal(2200, r[g.Players[1].PersonId].PayoutCents);
        Assert.Equal(1200, r[g.Players[1].PersonId].NetCents);
    }

    [Fact]
    public void Cash_sin_fichas_finales_no_se_puede_cerrar()
    {
        var g = NewGame(PayoutMode.Cash, 2);
        g.Players[0].FinalChips = 10;
        Assert.Throws<DomainException>(() => Payouts.Calculate(g));
    }

    [Fact]
    public void Split_reparte_por_mayor_resto()
    {
        Assert.Equal([34, 33, 33], Payouts.Split(100, [1, 1, 1]));
        Assert.Equal([0, 100], Payouts.Split(100, [0, 5]));
    }

    [Fact]
    public void Recomprar_despues_de_caer_devuelve_a_la_mesa()
    {
        var g = NewGame(PayoutMode.WinnerTakesAll, 3);
        Eliminate(g, 0);
        GameRules.AddRebuy(g, g.Players[0], 1);
        Assert.Null(g.Players[0].OutOrder);
        Assert.Equal(1, g.Players[0].Rebuys);
    }

    [Fact]
    public void El_ultimo_en_pie_no_puede_salir()
    {
        var g = NewGame(PayoutMode.WinnerTakesAll, 2);
        Eliminate(g, 0);
        Assert.Throws<DomainException>(() => GameRules.Out(g, g.Players[1], null));
    }

    [Fact]
    public void En_cash_quien_se_va_indica_sus_fichas()
    {
        var g = NewGame(PayoutMode.Cash, 3);
        Assert.Throws<DomainException>(() => GameRules.Out(g, g.Players[0], null));
        GameRules.Out(g, g.Players[0], 1200);
        Assert.Equal(1200, g.Players[0].FinalChips);
        Assert.Equal(1, g.Players[0].OutOrder);
    }

    [Fact]
    public void Finish_en_cash_usa_las_fichas_de_quien_sigue_y_cierra()
    {
        var g = NewGame(PayoutMode.Cash, 2);
        var now = DateTimeOffset.UtcNow;
        var results = GameRules.Finish(g, new Dictionary<Guid, long> { [g.Players[0].PersonId] = 500, [g.Players[1].PersonId] = 1500 }, now);
        Assert.Equal(GameStatus.Finished, g.Status);
        Assert.Equal(now, g.FinishedAt);
        Assert.Equal(-500, results.Single(r => r.PersonId == g.Players[0].PersonId).NetCents);
        Assert.Throws<DomainException>(() => GameRules.Pause(g, now));
    }

    [Fact]
    public void Finish_que_falla_no_cambia_el_estado()
    {
        var g = NewGame(PayoutMode.WinnerTakesAll, 3);
        Assert.Throws<DomainException>(() => GameRules.Finish(g, null, DateTimeOffset.UtcNow));
        Assert.Equal(GameStatus.Running, g.Status);
    }
}
