using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Poker.Api.Api;
using Poker.Api.Domain;
using Poker.Api.Timer;

namespace Poker.Tests.Api;

[Collection("api")]
public class GameApiTests(ApiFixture api)
{
    private static readonly List<ChipColor> Chips =
    [
        new() { Color = "blanco", Value = 25, CountPerPlayer = 20 },
        new() { Color = "rojo", Value = 100, CountPerPlayer = 5 },
    ];

    private static readonly List<BlindLevel> Levels =
    [
        new() { Small = 25, Big = 50, Minutes = 15 },
        new() { Small = 50, Big = 100, Minutes = 15 },
    ];

    private async Task<(HttpClient Client, TricountDto Tricount, Guid[] People)> Setup(params string[] names)
    {
        var c = api.Client($"{names[0]}-{Guid.NewGuid():N}@test.local");
        var t = await c.Post("/api/tricounts", new CreateTricountRequest("Partidas", names[0])).Ok<TricountDto>();
        foreach (var n in names.Skip(1)) t = await c.Post($"/api/tricounts/{t.Id}/people", new PersonRequest(n)).Ok<TricountDto>();
        return (c, t, names.Select(n => t.People.Single(p => p.Name == n).Id).ToArray());
    }

    [Fact]
    public async Task Quien_llega_tarde_entra_en_la_partida_y_en_el_reparto()
    {
        var (c, t, p) = await Setup("Ana", "Berto", "Carla");
        var game = await c.Post($"/api/tricounts/{t.Id}/games", new CreateGameRequest("Tarde", [p[0], p[1]], PayoutMode.Cash, 50, 50, Chips, Levels, null)).Ok<GameDto>();
        var joined = await c.Post($"/api/games/{game.Id}/players", new AddPlayerRequest(p[2])).Ok<GameActionResult>();
        Assert.Equal(150, joined.Game.PotCents);
        await c.Post($"/api/games/{game.Id}/finish", new FinishRequest([new(p[0], 0), new(p[1], 1000), new(p[2], 2000)], null)).Ok<GameActionResult>();
        t = await c.GetAsync($"/api/tricounts/{t.Id}").Ok<TricountDto>();
        Assert.Equal([-50L, 0L, 50L], p.Select(id => t.People.Single(x => x.Id == id).BalanceCents));
    }

    [Fact]
    public async Task Torneo_con_tops_inserta_el_movimiento_al_cerrar()
    {
        var (c, t, p) = await Setup("Ana", "Berto", "Carla", "Dani");
        var game = await c.Post($"/api/tricounts/{t.Id}/games", new CreateGameRequest("Jueves", [.. p], PayoutMode.TopPercent,
            1000, 500, Chips, Levels, [70, 30])).Ok<GameDto>();
        Assert.Equal(1000, game.StartingStack);
        Assert.Equal(4000, game.PotCents);
        Assert.Equal(GameStatus.Running, game.Status);
        Assert.NotNull(game.Clock.NextChangeAt);

        var r = await c.Post($"/api/games/{game.Id}/players/{p[3]}/rebuy", new RebuyRequest(1)).Ok<GameActionResult>();
        Assert.Equal(4500, r.Game.PotCents);
        await c.Post($"/api/games/{game.Id}/players/{p[3]}/out", new OutRequest(null)).Ok<GameActionResult>();
        await c.Post($"/api/games/{game.Id}/players/{p[2]}/out", new OutRequest(null)).Ok<GameActionResult>();
        await c.Post($"/api/games/{game.Id}/finish", new FinishRequest(null, null)).Problem(400);
        await c.Post($"/api/games/{game.Id}/players/{p[1]}/out", new OutRequest(null)).Ok<GameActionResult>();

        r = await c.Post($"/api/games/{game.Id}/finish", new FinishRequest(null, null)).Ok<GameActionResult>();
        Assert.Equal(GameStatus.Finished, r.Game.Status);
        Assert.NotNull(r.Game.MovementId);
        var ana = r.Game.Players.Single(x => x.PersonId == p[0]);
        Assert.Equal(1, ana.Position);
        Assert.Equal(3150, ana.PayoutCents);   // 70 % de 45 €
        Assert.Equal(2150, ana.NetCents);
        Assert.Equal(1350, r.Game.Players.Single(x => x.PersonId == p[1]).PayoutCents);

        var movements = await c.GetAsync($"/api/tricounts/{t.Id}/movements").Ok<List<MovementDto>>();
        var m = Assert.Single(movements);
        Assert.Equal(MovementType.Game, m.Type);
        Assert.Equal("Jueves", m.GameName);
        Assert.Equal(0, m.Lines.Sum(l => l.AmountCents));

        var detail = await c.GetAsync($"/api/tricounts/{t.Id}").Ok<TricountDto>();
        Assert.Equal(2150, detail.People.Single(x => x.Id == p[0]).BalanceCents);
        Assert.Equal(-1500, detail.People.Single(x => x.Id == p[3]).BalanceCents);

        // No se pueden borrar a mano los movimientos de partida.
        await c.DeleteAsync($"/api/tricounts/{t.Id}/movements/{m.Id}").Problem(400);
    }

    [Fact]
    public async Task Corregir_despues_recalcula_y_avisa_si_hay_reembolsos()
    {
        var (c, t, p) = await Setup("Eva", "Fede");
        var game = await c.Post($"/api/tricounts/{t.Id}/games", new CreateGameRequest("Cash", [.. p], PayoutMode.Cash,
            1000, 1000, Chips, Levels, null)).Ok<GameDto>();
        await c.Post($"/api/games/{game.Id}/players/{p[1]}/out", new OutRequest(500)).Ok<GameActionResult>();
        var r = await c.Post($"/api/games/{game.Id}/finish", new FinishRequest([new FinalChipsDto(p[0], 1500)], null)).Ok<GameActionResult>();
        Assert.Equal(500, r.Game.Players.Single(x => x.PersonId == p[0]).NetCents);
        Assert.Null(r.Warning);

        // Fede le paga a Eva los 5 € y después se corrige el recuento.
        await c.Post($"/api/tricounts/{t.Id}/movements", new MovementRequest(MovementType.Reimbursement, p[1], p[0], 500, null, null)).Ok<MovementDto>();
        r = await c.Put($"/api/games/{game.Id}/players/{p[1]}", new EditPlayerRequest(0, 1500, 1)).Ok<GameActionResult>();
        Assert.Contains("no cuadran", r.Warning);   // 3000 fichas contadas para 2000 en juego
        Assert.Contains("reembolsos", r.Warning);
        Assert.True(r.Game.AcceptChipMismatch);
        Assert.Equal(0, r.Game.Players.Single(x => x.PersonId == p[0]).NetCents);

        var movements = await c.GetAsync($"/api/tricounts/{t.Id}/movements").Ok<List<MovementDto>>();
        var gm = movements.Single(m => m.Type == MovementType.Game);
        Assert.All(gm.Lines, l => Assert.Equal(0, l.AmountCents));
    }

    [Fact]
    public async Task Las_fichas_contadas_por_color_se_guardan_solo_si_cuadran_con_los_puntos()
    {
        var (c, t, p) = await Setup("Rosa", "Saul");
        var game = await c.Post($"/api/tricounts/{t.Id}/games", new CreateGameRequest("Colores", [.. p], PayoutMode.Cash,
            1000, 1000, Chips, Levels, null)).Ok<GameDto>();
        GamePlayerDto Of(GameActionResult r, int i) => r.Game.Players.Single(x => x.PersonId == p[i]);

        // Fichas de 25 y de 100: 4 × 25 + 4 × 100 = 500.
        var r = await c.Post($"/api/games/{game.Id}/players/{p[1]}/out", new OutRequest(500, [4, 4])).Ok<GameActionResult>();
        Assert.Equal([4, 4], Of(r, 1).FinalChipCounts);
        r = await c.PostAsync($"/api/games/{game.Id}/players/{p[1]}/back", null).Ok<GameActionResult>();
        Assert.Empty(Of(r, 1).FinalChipCounts);
        await c.Post($"/api/games/{game.Id}/players/{p[1]}/out", new OutRequest(500, [4, 4])).Ok<GameActionResult>();
        r = await c.Post($"/api/games/{game.Id}/finish", new FinishRequest([new FinalChipsDto(p[0], 1500, [20, 10])], null)).Ok<GameActionResult>();
        Assert.Equal([20, 10], Of(r, 0).FinalChipCounts);
        Assert.Equal(500, Of(r, 0).NetCents);

        // Corregir con puntos que no salen de esas fichas: mandan los puntos y las fichas se olvidan.
        r = await c.Put($"/api/games/{game.Id}/players/{p[0]}", new EditPlayerRequest(0, 1400, null, [20, 10])).Ok<GameActionResult>();
        Assert.Equal(1400, Of(r, 0).FinalChips);
        Assert.Empty(Of(r, 0).FinalChipCounts);
        await c.Put($"/api/games/{game.Id}/players/{p[0]}", new EditPlayerRequest(0, 1500, null, [-4, 16])).Problem(400);
    }

    [Fact]
    public async Task Pausar_reanudar_y_saltar_nivel()
    {
        var (c, t, p) = await Setup("Gema", "Hugo");
        var game = await c.Post($"/api/tricounts/{t.Id}/games", new CreateGameRequest("Reloj", [.. p], PayoutMode.WinnerTakesAll,
            1000, 0, Chips, Levels, null)).Ok<GameDto>();
        var r = await c.PostAsync($"/api/games/{game.Id}/pause", null).Ok<GameActionResult>();
        Assert.Equal(GameStatus.Paused, r.Game.Status);
        Assert.True(r.Game.Clock.IsPaused);
        Assert.Null(r.Game.Clock.NextChangeAt);
        Assert.NotEqual(game.Clock.Version, r.Game.Clock.Version);

        r = await c.PostAsync($"/api/games/{game.Id}/resume", null).Ok<GameActionResult>();
        Assert.Equal(GameStatus.Running, r.Game.Status);

        r = await c.Post($"/api/games/{game.Id}/level", new ShiftLevelRequest(1)).Ok<GameActionResult>();
        Assert.Equal(1, r.Game.Clock.LevelIndex);
        Assert.Null(r.Game.Clock.NextChangeAt); // último nivel
    }

    [Fact]
    public async Task Ajustes_no_validos_se_rechazan()
    {
        var (c, t, p) = await Setup("Inés", "Juan");
        var msg = await c.Post($"/api/tricounts/{t.Id}/games", new CreateGameRequest("Mal", [.. p], PayoutMode.TopPercent,
            1000, 0, Chips, Levels, [60, 30])).Problem(400);
        Assert.Contains("100", msg);
        await c.Post($"/api/tricounts/{t.Id}/games", new CreateGameRequest("Solo", [p[0]], PayoutMode.WinnerTakesAll,
            1000, 0, Chips, Levels, null)).Problem(400);
    }

    [Fact]
    public async Task Borrar_la_partida_quita_su_movimiento_y_recuperarla_lo_devuelve()
    {
        var (c, t, p) = await Setup("Kike", "Luz");
        var game = await c.Post($"/api/tricounts/{t.Id}/games", new CreateGameRequest("Borrar", [.. p], PayoutMode.WinnerTakesAll,
            1000, 0, Chips, Levels, null)).Ok<GameDto>();
        await c.Post($"/api/games/{game.Id}/players/{p[1]}/out", new OutRequest(null)).Ok<GameActionResult>();
        await c.Post($"/api/games/{game.Id}/finish", new FinishRequest(null, null)).Ok<GameActionResult>();
        (await c.DeleteAsync($"/api/games/{game.Id}")).EnsureSuccessStatusCode();
        var detail = await c.GetAsync($"/api/tricounts/{t.Id}").Ok<TricountDto>();
        Assert.All(detail.People, x => Assert.Equal(0, x.BalanceCents));

        await c.PostAsync($"/api/games/{game.Id}/restore", null).Ok<GameActionResult>();
        detail = await c.GetAsync($"/api/tricounts/{t.Id}").Ok<TricountDto>();
        Assert.Equal(1000, detail.People.Single(x => x.Id == p[0]).BalanceCents);
    }

    [Fact]
    public async Task Temporizador_activo_aviso_de_vida_y_push_al_cambiar_de_nivel()
    {
        var (c, t, p) = await Setup("Mar", "Nico");
        var game = await c.Post($"/api/tricounts/{t.Id}/games", new CreateGameRequest("Push", [.. p], PayoutMode.WinnerTakesAll,
            1000, 0, Chips, Levels, null)).Ok<GameDto>();
        var device = await c.Post("/api/devices", new RegisterDeviceRequest(null, "https://fcm.googleapis.com/fcm/send/abc", "key", "auth")).Ok<DeviceDto>();
        Assert.True(device.HasPush);

        var g = await c.Post($"/api/devices/timer/activate?gameId={game.Id}", new TimerRequest(device.Id)).Ok<GameDto>();
        Assert.Equal(1, g.ActiveTimerDevices);
        var hb = await c.Post("/api/devices/heartbeat", new TimerRequest(device.Id)).Ok<HeartbeatResult>();
        Assert.True(hb.StillActive);
        Assert.Equal(g.Clock.Version, hb.Clock!.Version);

        // El programador no avisa todavía; tras saltar de nivel, sí.
        var sender = new FakePush();
        var scheduler = new TimerScheduler(api.Factory.Services.GetRequiredService<IServiceScopeFactory>(), new TimerSignal(), TimeProvider.System,
            Microsoft.Extensions.Logging.Abstractions.NullLogger<TimerScheduler>.Instance, sender, new KeepAwake(Microsoft.Extensions.Logging.Abstractions.NullLogger<KeepAwake>.Instance));
        await scheduler.Tick(CancellationToken.None);
        Assert.DoesNotContain(sender.Sent, s => s.Url.EndsWith(game.Id.ToString()));

        // Con el móvil bloqueado la página se congela y deja de dar señales: el aviso tiene que salir igual.
        await api.Db(db => db.Devices.Where(d => d.Id == device.Id).ExecuteUpdateAsync(s => s.SetProperty(d => d.LastHeartbeat, DateTimeOffset.UtcNow.AddHours(-2))));
        await c.Post($"/api/games/{game.Id}/level", new ShiftLevelRequest(1)).Ok<GameActionResult>();
        await scheduler.Tick(CancellationToken.None);
        var sent = Assert.Single(sender.Sent, s => s.Url.EndsWith(game.Id.ToString()));
        Assert.Contains("50/100", sent.Title); // las ciegas, en lo primero que se lee
        await scheduler.Tick(CancellationToken.None);
        Assert.Single(sender.Sent, s => s.Url.EndsWith(game.Id.ToString())); // no se repite

        await c.Post("/api/devices/timer/deactivate", new TimerRequest(device.Id)).Ok<DeviceDto>();
        g = await c.GetAsync($"/api/games/{game.Id}").Ok<GameDto>();
        Assert.Equal(0, g.ActiveTimerDevices);
    }

    [Theory]
    [InlineData("https://evil.example.com/push")]
    [InlineData("http://fcm.googleapis.com/fcm/send/abc")]
    [InlineData("https://fcm.googleapis.com.evil.com/x")]
    public async Task Solo_se_aceptan_servicios_push_conocidos(string endpoint)
    {
        var (c, _, _) = await Setup("Olga", "Pablo");
        await c.Post("/api/devices", new RegisterDeviceRequest(null, endpoint, "key", "auth")).Problem(400);
    }

    private class FakePush : IPushSender
    {
        public List<PushMessage> Sent { get; } = [];
        public string? PublicKey => "test";
        public Task<PushResult> Send(Poker.Api.Domain.Device device, PushMessage message, CancellationToken ct)
        {
            lock (Sent) Sent.Add(message);
            return Task.FromResult(PushResult.Sent);
        }
    }
}
