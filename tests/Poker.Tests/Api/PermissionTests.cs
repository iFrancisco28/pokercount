using Microsoft.EntityFrameworkCore;
using Poker.Api.Api;
using Poker.Api.Domain;
using Poker.Api.Timer;

namespace Poker.Tests.Api;

/// <summary>Cada uno toca lo que creó o donde participa; el administrador, todo. Y los implicados se enteran.</summary>
[Collection("api")]
public class PermissionTests(ApiFixture api)
{
    private static readonly List<ChipColor> Chips = [new() { Color = "Blanca", Value = 25, CountPerPlayer = 20 }];
    private static readonly List<BlindLevel> Levels = [new() { Small = 25, Big = 50, Minutes = 20 }, new() { Small = 50, Big = 100, Minutes = 20 }];

    private record Member(string Email, HttpClient Http, Guid Id);
    /// <summary>Ana crea el grupo; Beto, Carla y el administrador entran con el enlace; Dora no tiene cuenta.</summary>
    private record Scene(Guid T, Member Ana, Member Beto, Member Carla, Member Admin, Guid Dora);

    private async Task<Scene> Group()
    {
        var tag = Guid.NewGuid().ToString("N")[..8];
        var ana = api.Client($"ana-{tag}@test.local");
        var t = await ana.Post("/api/tricounts", new CreateTricountRequest("Permisos", "Ana")).Ok<TricountDto>();
        var dora = (await ana.Post($"/api/tricounts/{t.Id}/people", new PersonRequest("Dora")).Ok<TricountDto>()).People.Single(p => p.Name == "Dora").Id;
        async Task<Member> Join(string name, string email)
        {
            var c = api.Client(email);
            var joined = await c.Post($"/api/invites/{t.InviteCode}/join", new JoinRequest(null, name)).Ok<TricountDto>();
            await c.Post("/api/devices", new RegisterDeviceRequest(null, $"https://fcm.googleapis.com/fcm/send/{Guid.NewGuid()}", "key", "auth")).Ok<DeviceDto>();
            return new(email, c, joined.MyPersonId!.Value);
        }
        await ana.Post("/api/devices", new RegisterDeviceRequest(null, $"https://fcm.googleapis.com/fcm/send/{Guid.NewGuid()}", "key", "auth")).Ok<DeviceDto>();
        return new(t.Id, new($"ana-{tag}@test.local", ana, t.MyPersonId!.Value), await Join("Beto", $"beto-{tag}@test.local"),
            await Join("Carla", $"carla-{tag}@test.local"), await Join("Fran", ApiFixture.AdminEmail), dora);
    }

    private static Task<GameDto> NewGame(Scene s, Member by, params Guid[] players) =>
        by.Http.Post($"/api/tricounts/{s.T}/games", new CreateGameRequest("Viernes", [.. players], PayoutMode.WinnerTakesAll, 50, 50, Chips, Levels, null)).Ok<GameDto>();

    /// <summary>Los avisos salen aparte: se espera a que lleguen los que tienen que llegar.</summary>
    private async Task<List<PushMessage>> Notices(Member to, Guid about, int count)
    {
        List<PushMessage> found = [];
        for (var i = 0; i < 100; i++)
        {
            found = api.Push.Sent.Where(x => x.To == to.Email && x.Message.Tag.Contains(about.ToString())).Select(x => x.Message).ToList();
            if (found.Count >= count) break;
            await Task.Delay(20);
        }
        Assert.Equal(count, found.Count);
        return found;
    }

    [Fact]
    public async Task Una_partida_solo_la_cambia_quien_la_creo_quien_la_juega_o_el_administrador()
    {
        var s = await Group();
        var g = await NewGame(s, s.Ana, s.Beto.Id, s.Dora); // la crea Ana sin jugarla
        Assert.True(g.CanEdit);

        // Carla ni la creó ni juega: la ve, pero nada más.
        Assert.False((await s.Carla.Http.GetAsync($"/api/games/{g.Id}").Ok<GameDto>()).CanEdit);
        var url = $"/api/games/{g.Id}";
        var settings = new GameSettingsRequest("Otra", PayoutMode.WinnerTakesAll, 100, 100, Chips, Levels, null);
        foreach (var attempt in new Func<Task<HttpResponseMessage>>[]
        {
            () => s.Carla.Http.DeleteAsync(url),
            () => s.Carla.Http.PostAsync($"{url}/restore", null),
            () => s.Carla.Http.Put($"{url}/settings", settings),
            () => s.Carla.Http.Post($"{url}/players", new AddPlayerRequest(s.Carla.Id)), // tampoco colándose como jugadora
            () => s.Carla.Http.DeleteAsync($"{url}/players/{s.Beto.Id}"),
            () => s.Carla.Http.Put($"{url}/players/{s.Beto.Id}", new EditPlayerRequest(3, null, null)),
            () => s.Carla.Http.Post($"{url}/players/{s.Beto.Id}/rebuy", new RebuyRequest(1)),
            () => s.Carla.Http.Post($"{url}/players/{s.Beto.Id}/out", new OutRequest(null)),
            () => s.Carla.Http.PostAsync($"{url}/players/{s.Beto.Id}/back", null),
            () => s.Carla.Http.PostAsync($"{url}/pause", null),
            () => s.Carla.Http.PostAsync($"{url}/resume", null),
            () => s.Carla.Http.Post($"{url}/level", new ShiftLevelRequest(1)),
            () => s.Carla.Http.Post($"{url}/finish", new FinishRequest(null, null)),
        }) await attempt().Problem(403);

        await s.Beto.Http.Post($"{url}/players/{s.Beto.Id}/rebuy", new RebuyRequest(1)).Ok<GameActionResult>(); // la juega
        await s.Admin.Http.Put($"{url}/settings", settings).Ok<GameActionResult>();                              // ni la creó ni la juega
        (await s.Admin.Http.DeleteAsync(url)).EnsureSuccessStatusCode();
        await s.Ana.Http.PostAsync($"{url}/restore", null).Ok<GameActionResult>();                                // la creó
    }

    [Fact]
    public async Task Un_movimiento_solo_lo_cambia_quien_lo_apunto_quien_sale_en_el_o_el_administrador()
    {
        var s = await Group();
        var url = $"/api/tricounts/{s.T}/movements";
        // Beto apunta, a nombre de Ana, que Dora debe 5 € a Ana.
        var req = new MovementRequest(MovementType.Debt, s.Dora, s.Ana.Id, 500, null, s.Ana.Id);
        var m = await s.Beto.Http.Post(url, req).Ok<MovementDto>();

        Assert.False((await s.Carla.Http.GetAsync(url).Ok<List<MovementDto>>()).Single().CanEdit);
        await s.Carla.Http.Put($"{url}/{m.Id}", req with { AmountCents = 1 }).Problem(403);
        await s.Carla.Http.DeleteAsync($"{url}/{m.Id}").Problem(403);

        Assert.True((await s.Beto.Http.GetAsync(url).Ok<List<MovementDto>>()).Single().CanEdit); // lo apuntó él, aunque ponga otro nombre
        await s.Beto.Http.Put($"{url}/{m.Id}", req with { AmountCents = 600 }).Ok<MovementDto>();
        await s.Admin.Http.Put($"{url}/{m.Id}", req with { AmountCents = 700 }).Ok<MovementDto>();
        (await s.Ana.Http.DeleteAsync($"{url}/{m.Id}")).EnsureSuccessStatusCode();
        await s.Carla.Http.PostAsync($"{url}/{m.Id}/restore", null).Problem(403);
        await s.Ana.Http.PostAsync($"{url}/{m.Id}/restore", null).Ok<MovementDto>();
    }

    [Fact]
    public async Task El_grupo_lo_lleva_quien_lo_creo_y_nadie_se_hace_pasar_por_otro()
    {
        var s = await Group();
        var url = $"/api/tricounts/{s.T}";
        Assert.False((await s.Beto.Http.GetAsync(url).Ok<TricountDto>()).CanManage);
        await s.Beto.Http.DeleteAsync(url).Problem(403);
        await s.Beto.Http.Put(url, new RenameRequest("Mío")).Problem(403);
        await s.Beto.Http.PostAsync($"{url}/invite", null).Problem(403);
        await s.Beto.Http.DeleteAsync($"{url}/people/{s.Dora}").Problem(403);
        // Si no, bastaría con quitarle la cuenta a otro, o decir que eres él, para tocar sus partidas.
        await s.Beto.Http.PostAsync($"{url}/people/{s.Carla.Id}/unlink", null).Problem(403);
        await s.Beto.Http.Post($"{url}/me", new ChooseMeRequest(s.Dora)).Problem(403);

        // Su nombre sí, y a quien añadió él mientras no entre con su cuenta.
        await s.Beto.Http.Put($"{url}/people/{s.Beto.Id}", new PersonRequest("Beto G.")).Ok<TricountDto>();
        var eva = (await s.Beto.Http.Post($"{url}/people", new PersonRequest("Eva", true)).Ok<TricountDto>()).People.Single(p => p.Name == "Eva");
        Assert.True(eva.CanEdit);
        await s.Carla.Http.DeleteAsync($"{url}/people/{eva.Id}").Problem(403);
        await s.Beto.Http.DeleteAsync($"{url}/people/{eva.Id}").Ok<TricountDto>();

        var profile = (await s.Beto.Http.GetAsync($"{url}/profiles").Ok<List<ProfileDto>>()).First();
        Assert.False(profile.CanEdit);
        await s.Beto.Http.DeleteAsync($"{url}/profiles/{profile.Id}").Problem(403);

        Assert.True((await s.Admin.Http.GetAsync(url).Ok<TricountDto>()).CanManage);
        (await s.Admin.Http.DeleteAsync($"{url}/profiles/{profile.Id}")).EnsureSuccessStatusCode();
        (await s.Admin.Http.DeleteAsync(url)).EnsureSuccessStatusCode();
        await s.Beto.Http.PostAsync($"{url}/restore", null).Problem(403);
        await s.Ana.Http.PostAsync($"{url}/restore", null).Ok<TricountDto>();
    }

    [Fact]
    public async Task El_administrador_no_ve_los_grupos_en_los_que_no_esta()
    {
        var other = api.Client($"zoe-{Guid.NewGuid():N}@test.local");
        var t = await other.Post("/api/tricounts", new CreateTricountRequest("Privado", "Zoe")).Ok<TricountDto>();
        await api.Client(ApiFixture.AdminEmail).GetAsync($"/api/tricounts/{t.Id}").Problem(403);
        await api.Client(ApiFixture.AdminEmail).DeleteAsync($"/api/tricounts/{t.Id}").Problem(403);
    }

    [Fact]
    public async Task Si_quien_creo_el_grupo_borra_su_cuenta_lo_puede_llevar_otro()
    {
        var s = await Group();
        (await s.Ana.Http.DeleteAsync("/api/me")).EnsureSuccessStatusCode();
        await s.Beto.Http.Put($"/api/tricounts/{s.T}", new RenameRequest("Seguimos")).Ok<TricountDto>();
    }

    [Fact]
    public async Task Cada_cambio_de_una_partida_llega_a_los_que_estan_en_ella_menos_a_quien_lo_hace()
    {
        var s = await Group();
        var g = await NewGame(s, s.Ana, s.Ana.Id, s.Beto.Id, s.Dora);
        var url = $"/api/games/{g.Id}";
        Assert.Equal("Ana te ha apuntado a «Viernes»", (await Notices(s.Beto, g.Id, 1)).Last().Title);

        // Lo del juego en marcha no avisa: lo están viendo.
        await s.Ana.Http.Post($"{url}/players/{s.Dora}/rebuy", new RebuyRequest(1)).Ok<GameActionResult>();
        await s.Ana.Http.PostAsync($"{url}/pause", null).Ok<GameActionResult>();
        await s.Ana.Http.PostAsync($"{url}/resume", null).Ok<GameActionResult>();
        await s.Ana.Http.Post($"{url}/players/{s.Dora}/out", new OutRequest(null)).Ok<GameActionResult>();
        await s.Ana.Http.Post($"{url}/players/{s.Beto.Id}/out", new OutRequest(null)).Ok<GameActionResult>();

        await s.Ana.Http.Post($"{url}/finish", new FinishRequest(null, null)).Ok<GameActionResult>();
        var end = (await Notices(s.Beto, g.Id, 2)).Last();
        Assert.Equal("«Viernes» ha terminado", end.Title);
        Assert.Equal("Has perdido 0,50 €.", end.Body); // a cada uno, lo suyo
        Assert.False(end.Urgent);

        await s.Admin.Http.Put($"{url}/players/{s.Beto.Id}", new EditPlayerRequest(1, null, 2)).Ok<GameActionResult>();
        var fix = (await Notices(s.Beto, g.Id, 3)).Last();
        Assert.Equal("Fran ha corregido «Viernes»", fix.Title);
        Assert.Equal("Has perdido 1,00 €.", fix.Body);
        Assert.Equal("Has ganado 2,00 €.", (await Notices(s.Ana, g.Id, 1)).Single().Body); // de lo suyo no se había avisado a sí misma

        (await s.Beto.Http.DeleteAsync(url)).EnsureSuccessStatusCode();
        Assert.Equal("Beto ha borrado «Viernes»", (await Notices(s.Ana, g.Id, 2)).Last().Title);
        await Notices(s.Carla, g.Id, 0); // ni juega ni la creó
        await Notices(s.Admin, g.Id, 0);
    }

    [Fact]
    public async Task Un_movimiento_avisa_a_quien_sale_en_el_y_a_quien_ha_dejado_de_salir()
    {
        var s = await Group();
        var url = $"/api/tricounts/{s.T}/movements";
        var req = new MovementRequest(MovementType.Debt, s.Beto.Id, s.Ana.Id, 1250, null, null, "Cena");
        var m = await s.Ana.Http.Post(url, req).Ok<MovementDto>();
        var first = (await Notices(s.Beto, m.Id, 1)).Single();
        Assert.Equal("Ana ha apuntado una deuda", first.Title);
        Assert.Equal("Beto debe 12,50 € a Ana · Cena", first.Body);

        await s.Ana.Http.Put($"{url}/{m.Id}", req with { FromPersonId = s.Carla.Id, AmountCents = 5 }).Ok<MovementDto>();
        var changed = (await Notices(s.Beto, m.Id, 2)).Last();
        Assert.Equal("Carla debe 0,05 € a Ana · Cena\nAntes: Beto debe 12,50 € a Ana · Cena", changed.Body);
        await Notices(s.Carla, m.Id, 1);

        // Guardar sin cambiar nada no molesta a nadie.
        await s.Ana.Http.Put($"{url}/{m.Id}", req with { FromPersonId = s.Carla.Id, AmountCents = 5 }).Ok<MovementDto>();
        await Notices(s.Carla, m.Id, 1);

        (await s.Carla.Http.DeleteAsync($"{url}/{m.Id}")).EnsureSuccessStatusCode();
        Assert.Equal("Carla ha borrado una deuda", (await Notices(s.Ana, m.Id, 1)).Single().Title);
        await Notices(s.Beto, m.Id, 2);
    }

    [Fact]
    public async Task Se_puede_cambiar_el_dia_de_una_partida_sin_tocar_el_reloj()
    {
        var s = await Group();
        var day = new DateTimeOffset(2026, 12, 20, 11, 0, 0, TimeSpan.Zero);
        var today = await NewGame(s, s.Ana, s.Ana.Id, s.Beto.Id);
        var url = $"/api/games/{today.Id}";
        var settings = new GameSettingsRequest("La del 20", PayoutMode.WinnerTakesAll, 50, 50, Chips, Levels, null);
        var g = (await s.Ana.Http.Put($"{url}/settings", settings with { Date = day }).Ok<GameActionResult>()).Game;
        Assert.Equal(day, g.Date);
        Assert.Equal(0, g.Clock.LevelIndex); // sigue por donde iba
        Assert.Equal(today.StartedAt, g.StartedAt, TimeSpan.FromMilliseconds(1));

        await s.Ana.Http.Post($"{url}/players/{s.Beto.Id}/out", new OutRequest(null)).Ok<GameActionResult>();
        await s.Ana.Http.Post($"{url}/finish", new FinishRequest(null, null)).Ok<GameActionResult>();
        async Task<DateTimeOffset> MovementDay() => (await s.Ana.Http.GetAsync($"/api/tricounts/{s.T}/movements").Ok<List<MovementDto>>()).Single().Date;
        Assert.Equal(day, await MovementDay());

        // Ya cerrada también; y guardar los ajustes sin tocar la fecha la deja como estaba.
        await s.Ana.Http.Put($"{url}/settings", settings with { Date = day.AddDays(-1) }).Ok<GameActionResult>();
        await s.Ana.Http.Put($"{url}/settings", settings).Ok<GameActionResult>();
        Assert.Equal(day.AddDays(-1), await MovementDay());
        await s.Ana.Http.Put($"{url}/settings", settings with { Date = DateTimeOffset.UtcNow.AddDays(3) }).Problem(400);

        // La lista va por el día jugado, no por cuándo se apuntó.
        var old = await s.Ana.Http.Post($"/api/tricounts/{s.T}/games", new CreateGameRequest("Antigua", [s.Ana.Id, s.Beto.Id], PayoutMode.WinnerTakesAll, 50, 50, Chips, Levels, null, day.AddDays(-9))).Ok<GameDto>();
        Assert.Equal([today.Id, old.Id], (await s.Ana.Http.GetAsync($"/api/tricounts/{s.T}/games").Ok<List<GameSummaryDto>>()).Select(x => x.Id));
    }
}
