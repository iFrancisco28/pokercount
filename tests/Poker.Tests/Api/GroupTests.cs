using Microsoft.EntityFrameworkCore;
using Poker.Api.Api;
using Poker.Api.Domain;

namespace Poker.Tests.Api;

/// <summary>Los grupos en el día a día: el orden de la lista, irse, envíos repetidos y datos imposibles.</summary>
[Collection("api")]
public class GroupTests(ApiFixture api)
{
    private static readonly List<ChipColor> Chips = [new() { Color = "Blanca", Value = 25, CountPerPlayer = 20 }];
    private static readonly List<BlindLevel> Levels = [new() { Small = 25, Big = 50, Minutes = 20 }];

    private HttpClient New(out string email) => api.Client(email = $"g-{Guid.NewGuid():N}@test.local");
    private static Task<TricountDto> Create(HttpClient c, string name) => c.Post("/api/tricounts", new CreateTricountRequest(name, "Ana")).Ok<TricountDto>();
    private static async Task<List<TricountSummaryDto>> List(HttpClient c, bool deleted = false) => await c.GetAsync($"/api/tricounts?deleted={deleted}").Ok<List<TricountSummaryDto>>();
    private static async Task<Guid> Add(HttpClient c, Guid t, string name) =>
        (await c.Post($"/api/tricounts/{t}/people", new PersonRequest(name)).Ok<TricountDto>()).People.Single(p => p.Name == name).Id;

    [Fact]
    public async Task Sale_primero_el_grupo_que_se_toco_hace_menos()
    {
        var c = New(out _);
        var a = await Create(c, "A");
        var b = await Create(c, "B");
        Assert.Equal(["B", "A"], (await List(c)).Select(t => t.Name));
        var luis = await Add(c, a.Id, "Luis");
        Assert.Equal(["A", "B"], (await List(c)).Select(t => t.Name));

        // También cuenta lo que toca otra persona, y borrar algo.
        var beto = New(out _);
        await beto.Post($"/api/invites/{b.InviteCode}/join", new JoinRequest(null, "Beto")).Ok<TricountDto>();
        Assert.Equal(["B", "A"], (await List(c)).Select(t => t.Name));
        await c.DeleteAsync($"/api/tricounts/{a.Id}/people/{luis}").Ok<TricountDto>();
        Assert.Equal(["A", "B"], (await List(c)).Select(t => t.Name));
        await c.GetAsync($"/api/tricounts/{b.Id}").Ok<TricountDto>(); // mirar no es tocar
        Assert.Equal(["A", "B"], (await List(c)).Select(t => t.Name));
    }

    [Fact]
    public async Task Un_grupo_borrado_solo_lo_ofrece_recuperar_a_quien_lo_lleva()
    {
        var (ana, beto) = (New(out _), New(out _));
        var t = await Create(ana, "Borrado");
        await beto.Post($"/api/invites/{t.InviteCode}/join", new JoinRequest(null, "Beto")).Ok<TricountDto>();
        Assert.False((await List(beto)).Single().CanManage);
        (await ana.DeleteAsync($"/api/tricounts/{t.Id}")).EnsureSuccessStatusCode();
        Assert.True((await List(ana, deleted: true)).Single().CanManage);
        Assert.False((await List(beto, deleted: true)).Single().CanManage);
    }

    [Fact]
    public async Task Salir_de_un_grupo_deja_las_cuentas_y_los_avisos_en_orden()
    {
        var (ana, beto) = (New(out _), New(out var betoEmail));
        var t = await Create(ana, "Salir");
        await ana.PostAsync($"/api/tricounts/{t.Id}/leave", null).Problem(400); // se quedaría sin nadie que lo viera
        var joined = await beto.Post($"/api/invites/{t.InviteCode}/join", new JoinRequest(null, "Beto")).Ok<TricountDto>();
        var betoId = joined.MyPersonId!.Value;
        await ana.Post($"/api/tricounts/{t.Id}/movements", new MovementRequest(MovementType.Debt, betoId, t.MyPersonId!.Value, 700, null, null)).Ok<MovementDto>();
        var g = await ana.Post($"/api/tricounts/{t.Id}/games", new CreateGameRequest("Viernes", [t.MyPersonId.Value, betoId], PayoutMode.WinnerTakesAll, 100, 100, Chips, Levels, null)).Ok<GameDto>();
        var phone = await beto.Post("/api/devices", new RegisterDeviceRequest(null, null, null, null)).Ok<DeviceDto>();
        await beto.Post($"/api/devices/timer/activate?gameId={g.Id}", new TimerRequest(phone.Id)).Ok<GameDto>();

        (await beto.PostAsync($"/api/tricounts/{t.Id}/leave", null)).EnsureSuccessStatusCode();
        Assert.Empty(await List(beto));
        await beto.GetAsync($"/api/games/{g.Id}").Problem(403);
        Assert.Null(await api.Db(db => db.Devices.Where(d => d.AccountEmail == betoEmail).Select(d => d.ActiveTimerGameId).SingleAsync())); // ni ciegas de una mesa que ya no ve
        var after = (await ana.GetAsync($"/api/tricounts/{t.Id}").Ok<TricountDto>()).People.Single(p => p.Id == betoId);
        Assert.False(after.IsLinked);
        Assert.Equal(-700, after.BalanceCents); // lo que debe, lo sigue debiendo

        // Con el enlace vuelve a ser quien era, y no otra persona: así no se cuela en las partidas de nadie.
        var dora = await Add(ana, t.Id, "Dora");
        Assert.Contains("eras Beto", await beto.Post($"/api/invites/{t.InviteCode}/join", new JoinRequest(dora, null)).Problem(400));
        Assert.Equal(betoId, (await beto.Post($"/api/invites/{t.InviteCode}/join", new JoinRequest(betoId, null)).Ok<TricountDto>()).MyPersonId);

        // Si es quien lleva el grupo quien le quita la cuenta, es que se había equivocado y puede elegir otra.
        await ana.PostAsync($"/api/tricounts/{t.Id}/people/{betoId}/unlink", null).Ok<TricountDto>();
        Assert.Equal(dora, (await beto.Post($"/api/invites/{t.InviteCode}/join", new JoinRequest(dora, null)).Ok<TricountDto>()).MyPersonId);
    }

    [Fact]
    public async Task Repetir_un_envio_no_apunta_dos_veces()
    {
        var c = New(out _);
        var t = await Create(c, "Doble");
        var luis = await Add(c, t.Id, "Luis");
        var url = $"/api/tricounts/{t.Id}";
        var debt = new MovementRequest(MovementType.Debt, luis, t.MyPersonId!.Value, 500, null, null, null, Guid.NewGuid());
        var sent = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => c.Post($"{url}/movements", debt).Ok<MovementDto>()));
        Assert.All(sent, m => Assert.Equal(debt.Id, m.Id));
        Assert.Single(await c.GetAsync($"{url}/movements").Ok<List<MovementDto>>());
        // Si no se vio que ya estaba y se corrige el importe antes de reintentar, vale lo último.
        await c.Post($"{url}/movements", debt with { AmountCents = 550 }).Ok<MovementDto>();
        Assert.Equal(550, (await c.GetAsync($"{url}/movements").Ok<List<MovementDto>>()).Single().Lines.Max(l => l.AmountCents));

        var game = new CreateGameRequest("Viernes", [luis, t.MyPersonId.Value], PayoutMode.WinnerTakesAll, 100, 100, Chips, Levels, null, null, Guid.NewGuid());
        await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => c.Post($"{url}/games", game).Ok<GameDto>()));
        Assert.Equal(2, (await c.GetAsync($"{url}/games").Ok<List<GameSummaryDto>>()).Single().PlayerCount);

        // El identificador de algo ajeno no da acceso a ello.
        var other = New(out _);
        var mine = await Create(other, "Otro");
        var eva = await Add(other, mine.Id, "Eva");
        await other.Post($"/api/tricounts/{mine.Id}/movements", debt with { FromPersonId = eva, ToPersonId = mine.MyPersonId!.Value }).Problem(409);
        Assert.Equal(550, (await c.GetAsync($"{url}/movements").Ok<List<MovementDto>>()).Single().Lines.Max(l => l.AmountCents));
    }

    [Fact]
    public async Task La_clasificacion_cuenta_solo_partidas_cerradas()
    {
        var c = New(out _);
        var t = await Create(c, "Liga");
        var (ana, luis) = (t.MyPersonId!.Value, await Add(c, t.Id, "Luis"));
        var url = $"/api/tricounts/{t.Id}/games";
        async Task<Guid> Play(Guid? loser)
        {
            var g = await c.Post(url, new CreateGameRequest("Noche", [ana, luis], PayoutMode.WinnerTakesAll, 100, 100, Chips, Levels, null)).Ok<GameDto>();
            if (loser is null) return g.Id;
            await c.Post($"/api/games/{g.Id}/players/{loser}/out", new OutRequest(null)).Ok<GameActionResult>();
            await c.Post($"/api/games/{g.Id}/finish", new FinishRequest(null, null)).Ok<GameActionResult>();
            return g.Id;
        }
        await Play(luis);
        await Play(luis);
        await Play(ana);
        await Play(null); // en juego
        (await c.DeleteAsync($"/api/games/{await Play(ana)}")).EnsureSuccessStatusCode();

        var ranking = await c.GetAsync($"{url}/ranking").Ok<List<RankingDto>>();
        Assert.Equal([new(ana, "Ana", false, 3, 2, 100, 100), new RankingDto(luis, "Luis", false, 3, 1, -100, 100)], ranking);
        await New(out _).GetAsync($"{url}/ranking").Problem(403);
    }

    [Fact]
    public async Task Los_datos_imposibles_se_explican_y_no_rompen_nada()
    {
        var c = New(out _);
        var t = await Create(c, "Raro");
        var luis = await Add(c, t.Id, "Luis");
        var url = $"/api/tricounts/{t.Id}";
        await c.Put($"{url}/people/{luis}", new PersonRequest("ANA")).Problem(400); // ya hay una Ana
        await c.Put($"{url}/people/{luis}", new PersonRequest("luis")).Ok<TricountDto>(); // el suyo, sí

        var debt = new MovementRequest(MovementType.Debt, luis, t.MyPersonId!.Value, 500, null, null);
        await c.Post($"{url}/movements", debt with { Date = new DateTimeOffset(1200, 1, 1, 0, 0, 0, TimeSpan.Zero) }).Problem(400);
        var offset = new DateTimeOffset(2026, 12, 20, 1, 0, 0, TimeSpan.FromHours(2));
        Assert.Equal(offset, (await c.Post($"{url}/movements", debt with { Date = offset }).Ok<MovementDto>()).Date);

        var game = new CreateGameRequest("Viernes", [luis, t.MyPersonId.Value], PayoutMode.Cash, 100, 100, Chips, Levels, null);
        foreach (var bad in new[] { game with { Chips = null! }, game with { Levels = null! }, game with { PlayerPersonIds = null! }, game with { PayoutMode = PayoutMode.TopPercent } })
            await c.Post($"{url}/games", bad).Problem(400);
        var g = await c.Post($"{url}/games", game).Ok<GameDto>();
        await c.Post($"/api/games/{g.Id}/finish", new FinishRequest([new(luis, long.MaxValue), new(t.MyPersonId.Value, long.MaxValue)], true)).Problem(400);
        await c.Put($"/api/games/{g.Id}/players/{luis}", new EditPlayerRequest(int.MaxValue, null, null)).Problem(400);
        await c.Put($"/api/games/{g.Id}/players/{luis}", new EditPlayerRequest(0, null, int.MaxValue)).Problem(400);
        await c.Put($"/api/games/{g.Id}/players/{luis}", new EditPlayerRequest(0, long.MaxValue, 1)).Problem(400);
    }
}
