using System.Net;
using System.Net.Http.Headers;
using Microsoft.EntityFrameworkCore;
using Poker.Api.Api;
using Poker.Api.Domain;

namespace Poker.Tests.Api;

/// <summary>Gastos repartidos entre varios, como en Tricount, junto a las deudas sencillas de siempre.</summary>
[Collection("api")]
public class ExpenseTests(ApiFixture api)
{
    private record Trio(HttpClient Ana, HttpClient Beto, TricountDto T, Guid AnaId, Guid BetoId, Guid CarlaId)
    {
        public string Url => $"/api/tricounts/{T.Id}/expenses";
        public async Task<long[]> Balances()
        {
            var t = await Ana.GetAsync($"/api/tricounts/{T.Id}").Ok<TricountDto>();
            return [.. new[] { AnaId, BetoId, CarlaId }.Select(id => t.People.First(p => p.Id == id).BalanceCents)];
        }
        public ExpenseRequest Dinner(long cents = 3000, SplitMode mode = SplitMode.Equal, params ShareRequest[] shares) =>
            new(MovementType.Expense, AnaId, cents, mode, shares.Length > 0 ? [.. shares] : [new(AnaId, 0), new(BetoId, 0), new(CarlaId, 0)], "Cena", "food");
    }

    private async Task<Trio> Group()
    {
        var ana = api.Client($"ana-{Guid.NewGuid():N}@test.local");
        var beto = api.Client($"beto-{Guid.NewGuid():N}@test.local");
        var t = await ana.Post("/api/tricounts", new CreateTricountRequest("Viaje", "Ana")).Ok<TricountDto>();
        var betoId = (await beto.Post($"/api/invites/{t.InviteCode}/join", new JoinRequest(null, "Beto")).Ok<TricountDto>()).MyPersonId!.Value;
        t = await ana.Post($"/api/tricounts/{t.Id}/people", new PersonRequest("Carla")).Ok<TricountDto>();
        return new Trio(ana, beto, t, t.MyPersonId!.Value, betoId, t.People.First(p => p.Name == "Carla").Id);
    }

    [Fact]
    public async Task Un_gasto_entre_tres_convive_con_las_deudas_de_siempre()
    {
        var s = await Group();
        var m = await s.Ana.Post(s.Url, s.Dinner()).Ok<MovementDto>();
        Assert.Equal((MovementType.Expense, s.AnaId, 3000L, "food"), (m.Type, m.Expense!.PaidByPersonId, m.Expense.TotalCents, m.Expense.Category));
        Assert.Equal<long[]>([2000, -1000, -1000], await s.Balances());

        await s.Ana.Post($"/api/tricounts/{s.T.Id}/movements", new MovementRequest(MovementType.Debt, s.AnaId, s.BetoId, 400, null, null, "Taxi")).Ok<MovementDto>();
        Assert.Equal<long[]>([1600, -600, -1000], await s.Balances());
        var list = await s.Ana.GetAsync($"/api/tricounts/{s.T.Id}/movements").Ok<List<MovementDto>>();
        Assert.Null(list.Single(x => x.Type == MovementType.Debt).Expense);

        (await s.Ana.DeleteAsync($"/api/tricounts/{s.T.Id}/movements/{m.Id}")).EnsureSuccessStatusCode();
        Assert.Equal<long[]>([-400, 400, 0], await s.Balances());
        await s.Ana.PostAsync($"/api/tricounts/{s.T.Id}/movements/{m.Id}/restore", null).Ok<MovementDto>();
        Assert.Equal<long[]>([1600, -600, -1000], await s.Balances());
    }

    [Fact]
    public async Task Se_corrige_el_reparto_y_quien_participa()
    {
        var s = await Group();
        var m = await s.Ana.Post(s.Url, s.Dinner()).Ok<MovementDto>();
        m = await s.Beto.Put($"{s.Url}/{m.Id}", s.Dinner(3000, SplitMode.Parts, new ShareRequest(s.AnaId, 200), new ShareRequest(s.BetoId, 100))).Ok<MovementDto>();
        Assert.Equal<long[]>([1000, -1000, 0], await s.Balances());
        Assert.Equal(2, m.Lines.Count);
        await s.Beto.Put($"{s.Url}/{m.Id}", s.Dinner(3000, SplitMode.Amounts, new ShareRequest(s.BetoId, 500), new ShareRequest(s.CarlaId, 2500))).Ok<MovementDto>();
        Assert.Equal<long[]>([3000, -500, -2500], await s.Balances());
        await s.Beto.Put($"{s.Url}/{m.Id}", s.Dinner() with { Type = MovementType.Income, Category = null }).Ok<MovementDto>();
        Assert.Equal<long[]>([-2000, 1000, 1000], await s.Balances());
        await s.Beto.GetAsync($"/api/tricounts/{s.T.Id}/audit").Ok<List<AuditEntryDto>>();
    }

    [Fact]
    public async Task Repetir_el_envio_no_lo_apunta_dos_veces()
    {
        var s = await Group();
        var req = s.Dinner() with { Id = Guid.NewGuid() };
        await s.Ana.Post(s.Url, req).Ok<MovementDto>();
        await s.Ana.Post(s.Url, req with { AmountCents = 6000 }).Ok<MovementDto>();
        Assert.Equal<long[]>([4000, -2000, -2000], await s.Balances());
        Assert.Single(await s.Ana.GetAsync($"/api/tricounts/{s.T.Id}/movements").Ok<List<MovementDto>>());
        // El mismo identificador por la vía sencilla no lo convierte en una deuda.
        Assert.False((await s.Ana.Post($"/api/tricounts/{s.T.Id}/movements", new MovementRequest(MovementType.Debt, s.AnaId, s.BetoId, 1, null, null, null, req.Id))).IsSuccessStatusCode);
        await s.Ana.Put($"/api/tricounts/{s.T.Id}/movements/{req.Id}", new MovementRequest(MovementType.Debt, s.AnaId, s.BetoId, 1, null, null, null)).Problem(400);
        Assert.Equal<long[]>([4000, -2000, -2000], await s.Balances());
    }

    [Fact]
    public async Task En_otra_moneda_los_saldos_van_en_euros()
    {
        var s = await Group();
        var m = await s.Ana.Post(s.Url, s.Dinner(10_000, SplitMode.Amounts, new ShareRequest(s.AnaId, 2500), new ShareRequest(s.BetoId, 7500)) with { Currency = "usd", Rate = 0.9m }).Ok<MovementDto>();
        Assert.Equal(("USD", 10_000L, 0.9m, 9000L), (m.Expense!.Currency!, m.Expense.OriginalCents!.Value, m.Expense.Rate!.Value, m.Expense.TotalCents));
        Assert.Equal<long[]>([6750, -6750, 0], await s.Balances());
        await s.Ana.Post(s.Url, s.Dinner() with { Currency = "USD" }).Problem(400);
        await s.Ana.Post(s.Url, s.Dinner(200_000_000) with { Currency = "IDR", Rate = 0.00005m }).Ok<MovementDto>(); // dos millones de rupias son 100 €
        await s.Ana.Post(s.Url, s.Dinner(200_000_000)).Problem(400);
    }

    [Fact]
    public async Task Lo_que_no_vale_se_rechaza_y_no_deja_nada()
    {
        var s = await Group();
        var other = await Group();
        ExpenseRequest[] bad =
        [
            s.Dinner(0), s.Dinner(-5), s.Dinner() with { Shares = [] }, s.Dinner() with { Shares = null! }, s.Dinner() with { Type = MovementType.Game }, s.Dinner() with { Type = MovementType.Debt },
            s.Dinner() with { PaidByPersonId = other.AnaId }, s.Dinner(3000, SplitMode.Equal, new ShareRequest(other.BetoId, 0)), s.Dinner() with { RecordedByPersonId = other.AnaId },
            s.Dinner() with { Category = "<script>" }, s.Dinner() with { Currency = "EUROS", Rate = 1 }, s.Dinner() with { Currency = "USD", Rate = -1 },
            s.Dinner(1000, SplitMode.Amounts, new ShareRequest(s.AnaId, 999)), s.Dinner() with { Description = new string('a', 81) },
        ];
        foreach (var req in bad) await s.Ana.Post(s.Url, req).Problem(400);
        Assert.Equal<long[]>([0, 0, 0], await s.Balances());
        await other.Ana.Post(s.Url, s.Dinner()).Problem(403);
    }

    [Fact]
    public async Task Solo_lo_cambia_quien_participa_y_a_cada_uno_le_llega_lo_suyo()
    {
        var s = await Group();
        var m = await s.Ana.Post(s.Url, s.Dinner(3000, SplitMode.Equal, new ShareRequest(s.AnaId, 0), new ShareRequest(s.CarlaId, 0))).Ok<MovementDto>();
        await s.Beto.Put($"{s.Url}/{m.Id}", s.Dinner()).Problem(403);
        await s.Ana.Put($"{s.Url}/{m.Id}", s.Dinner()).Ok<MovementDto>();
        await s.Ana.Put($"{s.Url}/{m.Id}", s.Dinner()).Ok<MovementDto>(); // guardar igual no molesta
        var notice = Assert.Single(await s.Beto.GetAsync("/api/notices").Ok<List<NoticeDto>>());
        Assert.Equal("Ana ha cambiado un gasto", notice.Title);
        Assert.Contains("Ana pagó 30,00 €, entre 3 · Cena", notice.Body);
        Assert.Contains("Te tocan 10,00 €", notice.Body);
    }

    [Fact]
    public async Task La_foto_del_tique_solo_la_ve_el_grupo()
    {
        var s = await Group();
        var m = await s.Ana.Post(s.Url, s.Dinner()).Ok<MovementDto>();
        var url = $"{s.Url}/{m.Id}/photo";
        static ByteArrayContent Photo(params byte[] bytes) => new(bytes) { Headers = { ContentType = new MediaTypeHeaderValue("image/jpeg") } };
        byte[] jpeg = [0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3];

        await s.Ana.GetAsync(url).Problem(404);
        await s.Ana.PutAsync(url, Photo([.. "<svg onload=alert(1)>"u8])).Problem(400);
        (await s.Ana.PutAsync(url, Photo(jpeg))).EnsureSuccessStatusCode();
        var got = await s.Beto.GetAsync(url);
        Assert.Equal(("image/jpeg", HttpStatusCode.OK), (got.Content.Headers.ContentType!.MediaType!, got.StatusCode));
        Assert.Equal(jpeg, await got.Content.ReadAsByteArrayAsync());
        Assert.NotNull((await s.Ana.GetAsync($"/api/tricounts/{s.T.Id}/movements").Ok<List<MovementDto>>()).Single().Expense!.PhotoAt);

        var stranger = await Group();
        await stranger.Ana.GetAsync(url).Problem(403);
        await stranger.Ana.GetAsync($"{stranger.Url}/{m.Id}/photo").Problem(404);
        await stranger.Ana.PutAsync(url, Photo(jpeg)).Problem(403);

        (await s.Beto.DeleteAsync(url)).EnsureSuccessStatusCode();
        Assert.Equal(0, await api.Db(db => db.ReceiptPhotos.CountAsync(p => p.TricountId == s.T.Id)));
    }

    [Fact]
    public async Task Archivar_un_grupo_solo_lo_aparta_de_tu_lista()
    {
        var s = await Group();
        (await s.Ana.Put($"/api/tricounts/{s.T.Id}/archive", new ArchiveRequest(true))).EnsureSuccessStatusCode();
        Assert.True(Assert.Single(await s.Ana.GetAsync("/api/tricounts").Ok<List<TricountSummaryDto>>()).IsArchived);
        Assert.False(Assert.Single(await s.Beto.GetAsync("/api/tricounts").Ok<List<TricountSummaryDto>>()).IsArchived);
        Assert.DoesNotContain(await s.Ana.GetAsync($"/api/tricounts/{s.T.Id}/audit").Ok<List<AuditEntryDto>>(), a => a.Action == AuditAction.Edit);
    }
}
