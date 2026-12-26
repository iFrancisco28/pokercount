using Microsoft.EntityFrameworkCore;
using Poker.Api.Api;
using Poker.Api.Domain;

namespace Poker.Tests.Api;

/// <summary>Las novedades de la campana: están aunque al móvil no le llegue el aviso.</summary>
[Collection("api")]
public class NoticeTests(ApiFixture api)
{
    private static Task<List<NoticeDto>> List(HttpClient c) => c.GetAsync("/api/notices").Ok<List<NoticeDto>>();

    /// <summary>Ana y Beto en un grupo, sin avisos en ningún móvil.</summary>
    private async Task<(HttpClient Ana, HttpClient Beto, string BetoEmail, TricountDto T, Guid BetoId)> Group()
    {
        var ana = api.Client($"ana-{Guid.NewGuid():N}@test.local");
        var email = $"beto-{Guid.NewGuid():N}@test.local";
        var beto = api.Client(email);
        var t = await ana.Post("/api/tricounts", new CreateTricountRequest("Jueves", "Ana")).Ok<TricountDto>();
        var joined = await beto.Post($"/api/invites/{t.InviteCode}/join", new JoinRequest(null, "Beto")).Ok<TricountDto>();
        return (ana, beto, email, t, joined.MyPersonId!.Value);
    }

    private static Task<MovementDto> Debt(HttpClient c, TricountDto t, Guid from, Guid to, long cents) =>
        c.Post($"/api/tricounts/{t.Id}/movements", new MovementRequest(MovementType.Debt, from, to, cents, null, null, "Cena")).Ok<MovementDto>();

    [Fact]
    public async Task Lo_que_otro_cambia_queda_en_tus_novedades_aunque_no_tengas_avisos()
    {
        var s = await Group();
        await Debt(s.Ana, s.T, s.BetoId, s.T.MyPersonId!.Value, 1250);
        var first = Assert.Single(await List(s.Beto));
        Assert.Equal(("Ana ha apuntado una deuda", "Beto debe 12,50 € a Ana · Cena", "Jueves", $"/t/{s.T.Id}", true),
            (first.Title, first.Body, first.Group, first.Url, first.IsNew));
        Assert.Empty(await List(s.Ana)); // quien lo hace ya lo sabe

        // Al abrirlas dejan de ser nuevas, pero no la que llega mientras tanto.
        await Debt(s.Ana, s.T, s.BetoId, s.T.MyPersonId!.Value, 300);
        (await s.Beto.Post("/api/notices/read", new ReadNoticesRequest(first.Id))).EnsureSuccessStatusCode();
        Assert.Equal([true, false], (await List(s.Beto)).Select(n => n.IsNew));
    }

    [Fact]
    public async Task Nadie_marca_como_vistas_las_de_otro()
    {
        var s = await Group();
        await Debt(s.Ana, s.T, s.BetoId, s.T.MyPersonId!.Value, 100);
        (await s.Ana.Post("/api/notices/read", new ReadNoticesRequest(long.MaxValue))).EnsureSuccessStatusCode();
        Assert.True(Assert.Single(await List(s.Beto)).IsNew);
        await api.Factory.CreateClient().GetAsync("/api/notices").Problem(401);
    }

    [Fact]
    public async Task Al_salir_del_grupo_o_borrar_la_cuenta_se_van_las_novedades()
    {
        var s = await Group();
        await Debt(s.Ana, s.T, s.BetoId, s.T.MyPersonId!.Value, 100);
        (await s.Beto.PostAsync($"/api/tricounts/{s.T.Id}/leave", null)).EnsureSuccessStatusCode();
        Assert.Empty(await List(s.Beto));

        await s.Beto.Post($"/api/invites/{s.T.InviteCode}/join", new JoinRequest(s.BetoId, null)).Ok<TricountDto>();
        await Debt(s.Ana, s.T, s.BetoId, s.T.MyPersonId!.Value, 200);
        Assert.Contains("Ana ha apuntado una deuda", await s.Beto.GetStringAsync("/api/me/export"));
        (await s.Beto.DeleteAsync("/api/me")).EnsureSuccessStatusCode();
        Assert.Equal(0, await api.Db(db => db.Notices.CountAsync(n => n.AccountEmail == s.BetoEmail)));
    }

    [Fact]
    public async Task Las_de_hace_mas_de_dos_meses_se_borran_solas()
    {
        var s = await Group();
        await Debt(s.Ana, s.T, s.BetoId, s.T.MyPersonId!.Value, 100);
        await api.Db(db => db.Notices.Where(n => n.AccountEmail == s.BetoEmail).ExecuteUpdateAsync(x => x.SetProperty(n => n.At, DateTimeOffset.UtcNow.AddDays(-61))));
        await Debt(s.Ana, s.T, s.BetoId, s.T.MyPersonId!.Value, 200);
        Assert.Contains("2,00", Assert.Single(await List(s.Beto)).Body);
    }
}
