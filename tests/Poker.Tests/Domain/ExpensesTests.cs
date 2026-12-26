using Poker.Api.Api;
using Poker.Api.Domain;

namespace Poker.Tests.Domain;

public class ExpensesTests
{
    private static readonly Guid A = Guid.NewGuid(), B = Guid.NewGuid(), C = Guid.NewGuid();

    private static long[] Split(long total, SplitMode mode, params long[] weights) =>
        [.. Expenses.Split(total, total, mode, [.. weights.Select((w, i) => (new[] { A, B, C }[i], w))]).Select(s => s.AmountCents)];

    [Fact]
    public void A_partes_iguales_los_centimos_sueltos_no_se_pierden() => Assert.Equal([334, 333, 333], Split(1000, SplitMode.Equal, 0, 0, 0));

    [Fact]
    public void Por_porciones_una_pareja_paga_el_doble() => Assert.Equal([2000, 1000], Split(3000, SplitMode.Parts, 200, 100));

    [Fact]
    public void Valen_medias_porciones() => Assert.Equal([1500, 1000, 500], Split(3000, SplitMode.Parts, 150, 100, 50));

    [Fact]
    public void Por_importes_cada_uno_lo_suyo() => Assert.Equal([1234, 66], Split(1300, SplitMode.Amounts, 1234, 66));

    [Fact]
    public void Por_porcentajes() => Assert.Equal([6000, 4000], Split(10000, SplitMode.Percent, 6000, 4000));

    [Theory]
    [InlineData(SplitMode.Amounts, 500, 400)]   // no suman
    [InlineData(SplitMode.Percent, 5000, 4900)]
    [InlineData(SplitMode.Parts, 100, 0)]
    [InlineData(SplitMode.Parts, 100, -100)]
    [InlineData(SplitMode.Amounts, 1100, -100)]
    [InlineData(SplitMode.Parts, long.MaxValue, 100)]
    [InlineData(SplitMode.Amounts, long.MaxValue, long.MaxValue)]
    public void Un_reparto_que_no_cuadra_se_rechaza(SplitMode mode, long a, long b) => Assert.Throws<DomainException>(() => Split(1000, mode, a, b));

    [Fact]
    public void Sin_nadie_o_con_alguien_repetido_se_rechaza()
    {
        Assert.Throws<DomainException>(() => Split(1000, SplitMode.Equal));
        Assert.Throws<DomainException>(() => Expenses.Split(1000, 1000, SplitMode.Equal, [(A, 0), (A, 0)]));
    }

    [Fact]
    public void Con_cualquier_total_y_reparto_los_saldos_suman_cero()
    {
        var random = new Random(7);
        for (var i = 0; i < 2000; i++)
        {
            var people = Enumerable.Range(0, random.Next(1, 12)).Select(_ => (Guid.NewGuid(), (long)random.Next(1, 1000))).ToList();
            var total = random.Next(1, 5_000_000);
            var shares = Expenses.Split(total, total, SplitMode.Parts, people);
            Assert.Equal(total, shares.Sum(s => s.AmountCents));
            Assert.All(shares, s => Assert.True(s.AmountCents >= 0));
            var payer = random.Next(2) == 0 ? people[0].Item1 : Guid.NewGuid();
            Assert.Equal(0, Expenses.Net(MovementType.Expense, payer, total, shares).Values.Sum());
            Assert.Equal(0, Expenses.Net(MovementType.Income, payer, total, shares).Values.Sum());
        }
    }

    [Fact]
    public void A_quien_paga_le_deben_todo_menos_su_parte_y_en_un_ingreso_al_reves()
    {
        List<ExpenseShare> shares = [new(A, 0, 1000), new(B, 0, 1000)];
        Assert.Equal((1000, -1000), (Expenses.Net(MovementType.Expense, A, 2000, shares)[A], Expenses.Net(MovementType.Expense, A, 2000, shares)[B]));
        Assert.Equal((-1000, 1000), (Expenses.Net(MovementType.Income, A, 2000, shares)[A], Expenses.Net(MovementType.Income, A, 2000, shares)[B]));
        Assert.Equal(2000, Expenses.Net(MovementType.Expense, C, 2000, shares)[C]); // invita quien no participa
    }

    [Fact]
    public void Lee_los_cambios_del_banco_central()
    {
        var rates = ExchangeRates.Parse("""
            <gesmes:Envelope xmlns:gesmes="http://www.gesmes.org/xml/2002-08-01" xmlns="http://www.ecb.int/vocabulary/2002-08-01/eurofxref">
              <Cube><Cube time="2026-12-24"><Cube currency="USD" rate="1.0800"/><Cube currency="GBP" rate="0.85"/></Cube></Cube>
            </gesmes:Envelope>
            """);
        Assert.Equal(("2026-12-24", 1.08m, 0.85m), (rates.Date, rates.PerEuro["USD"], rates.PerEuro["GBP"]));
    }
}
