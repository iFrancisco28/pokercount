using Microsoft.EntityFrameworkCore;
using Poker.Api.Api;
using Poker.Api.Domain;

namespace Poker.Tests.Api;

/// <summary>Varios móviles tocando lo mismo a la vez: no se pierde ni se duplica nada.</summary>
[Collection("api")]
public class ConcurrencyTests(ApiFixture api)
{
    private async Task<(HttpClient C, TricountDto T, GameDto G)> NewGame(PayoutMode mode = PayoutMode.Cash)
    {
        var c = api.Client($"conc-{Guid.NewGuid():N}@test.local");
        var t = await c.Post("/api/tricounts", new CreateTricountRequest("A la vez", "Ana")).Ok<TricountDto>();
        t = await c.Post($"/api/tricounts/{t.Id}/people", new PersonRequest("Berto")).Ok<TricountDto>();
        var g = await c.Post($"/api/tricounts/{t.Id}/games", new CreateGameRequest("Mesa", t.People.Select(p => p.Id).ToList(), mode, 1000, 1000,
            [new ChipColor { Color = "roja", Value = 100, CountPerPlayer = 10 }], [new BlindLevel { Small = 1, Big = 2, Minutes = 20 }], null)).Ok<GameDto>();
        return (c, t, g);
    }

    [Fact]
    public async Task Rebuys_a_la_vez_se_suman_todos()
    {
        var (c, _, g) = await NewGame();
        var results = await Task.WhenAll(Enumerable.Range(0, 8).Select(i =>
            c.Post($"/api/games/{g.Id}/players/{g.Players[i % 2].PersonId}/rebuy", new RebuyRequest(1))));
        var ok = results.Count(r => r.IsSuccessStatusCode);
        var after = await c.GetAsync($"/api/games/{g.Id}").Ok<GameDto>();
        Assert.Equal(ok, after.Players.Sum(p => p.Rebuys)); // lo que se confirmó, está
        Assert.True(ok >= 4, $"solo entraron {ok}");
        Assert.All(results.Where(r => !r.IsSuccessStatusCode), r => Assert.Equal(409, (int)r.StatusCode));
    }

    [Fact]
    public async Task Cerrar_a_la_vez_desde_varios_moviles_crea_un_solo_movimiento()
    {
        var (c, t, g) = await NewGame();
        var body = new FinishRequest(g.Players.Select(p => new FinalChipsDto(p.PersonId, 1000)).ToList(), null);
        var results = await Task.WhenAll(Enumerable.Range(0, 6).Select(_ => c.Post($"/api/games/{g.Id}/finish", body)));
        Assert.Single(results, r => r.IsSuccessStatusCode);
        var movements = await api.Db(db => db.Movements.IgnoreQueryFilters().CountAsync(m => m.GameId == g.Id));
        Assert.Equal(1, movements);
        var detail = await c.GetAsync($"/api/tricounts/{t.Id}").Ok<TricountDto>();
        Assert.Equal(0, detail.People.Sum(p => p.BalanceCents));
    }

    [Fact]
    public async Task Unirse_dos_veces_a_la_vez_no_te_duplica()
    {
        var (_, t, _) = await NewGame();
        var email = $"doble-{Guid.NewGuid():N}@test.local";
        var c = api.Client(email);
        var results = await Task.WhenAll(Enumerable.Range(0, 5).Select(i => c.Post($"/api/invites/{t.InviteCode}/join", new JoinRequest(null, $"Carla {i}"))));
        Assert.Contains(results, r => r.IsSuccessStatusCode);
        Assert.Equal(1, await api.Db(db => db.People.CountAsync(p => p.TricountId == t.Id && p.AccountEmail == email)));
    }
}
