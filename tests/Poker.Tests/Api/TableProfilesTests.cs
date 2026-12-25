using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql;
using Poker.Api.Api;
using Poker.Api.Data;
using Poker.Api.Domain;

namespace Poker.Tests.Api;

[Collection("api")]
public class TableProfilesTests(ApiFixture api)
{
    [Fact]
    public async Task Un_grupo_nace_con_dos_mesas_y_en_las_dos_se_empieza_igual_de_hondo()
    {
        var c = api.Client($"mesas-{Guid.NewGuid():N}@test.local");
        var t = await c.Post("/api/tricounts", new CreateTricountRequest("Mesas", "Ana")).Ok<TricountDto>();
        var tables = (await c.GetAsync($"/api/tricounts/{t.Id}/profiles").Ok<List<ProfileDto>>()).Where(p => p.Kind == ProfileKind.Table).ToList();
        Assert.Equal(["Estándar (5.000)", "Fichas pequeñas (1.000)"], tables.Select(p => p.Name));
        Assert.Equal([5L, 10L, 20L, 50L, 100L], tables[1].Chips.Select(x => x.Value));
        Assert.All(tables, p =>
        {
            Assert.Equal(100, p.Chips.Sum(x => x.Value * x.CountPerPlayer) / p.Levels[0].Big);
            Assert.All(p.Levels, l => Assert.Equal(0, l.Small % p.Chips.Min(x => x.Value))); // todas se pueden pagar
        });
        Assert.Equal(tables[0].Levels.Select(l => l.Big), tables[1].Levels.Select(l => l.Big * 5));
    }

    [Fact]
    public async Task Al_actualizar_no_se_pierde_ningun_perfil_de_los_de_antes()
    {
        var cs = new NpgsqlConnectionStringBuilder(api.ConnectionString) { Database = $"antes_{Guid.NewGuid():N}" }.ConnectionString;
        await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(cs).Options);
        await db.GetService<IMigrator>().MigrateAsync("Sessions");
        var (group, noChips) = (Guid.NewGuid(), Guid.NewGuid());
        foreach (var (id, code) in new[] { (group, "a"), (noChips, "b") })
            await db.Database.ExecuteSqlAsync($"""INSERT INTO "Tricounts" ("Id", "Name", "CreatedByAccount", "InviteCode", "CreatedAt", "IsDeleted") VALUES ({id}, 'G', 'x', {code}, now(), false)""");
        async Task Old(Guid tricount, string kind, string name, string chips, string levels) => await db.Database.ExecuteSqlAsync($"""
            INSERT INTO "Profiles" ("Id", "TricountId", "Kind", "Name", "Chips", "Levels", "PayoutMode", "PrizePercents", "IsDeleted")
            VALUES (gen_random_uuid(), {tricount}, {kind}, {name}, {chips}::jsonb, {levels}::jsonb, 'WinnerTakesAll', '[]'::jsonb, false)
            """);
        static string Chip(int value) => $$"""[{"color":"roja","value":{{value}},"countPerPlayer":10}]""";
        static string Level(int small) => $$"""[{"small":{{small}},"big":{{small * 2}},"ante":0,"minutes":15,"isBreak":false}]""";
        await Old(group, "Chips", "Estándar (5.000)", Chip(25), "[]");
        await Old(group, "Chips", "Mis fichas", Chip(3), "[]");
        await Old(group, "Blinds", "Estándar (20 min)", "[]", Level(25));
        await Old(group, "Blinds", "A toda prisa", "[]", Level(100));
        await Old(group, "Prizes", "70/30", "[]", "[]");
        await Old(noChips, "Blinds", "Solo ciegas", "[]", Level(7));

        await db.Database.MigrateAsync();

        var after = await db.Profiles.AsNoTracking().Where(p => p.TricountId == group).ToListAsync();
        (long Chip, long Small) Table(string name) { var p = after.Single(p => p.Name == name); Assert.Equal(ProfileKind.Table, p.Kind); return (p.Chips[0].Value, p.Levels[0].Small); }
        Assert.Equal((25, 25), Table("Estándar (5.000)"));
        Assert.Equal((3, 25), Table("Mis fichas"));
        Assert.Equal((25, 100), Table("A toda prisa"));
        Assert.Equal((5, 5), Table("Fichas pequeñas (1.000)"));
        Assert.Equal(5, after.Count); // las ciegas estándar ya van dentro de los demás
        var only = await db.Profiles.AsNoTracking().SingleAsync(p => p.TricountId == noChips && p.Name == "Solo ciegas");
        Assert.Equal((25L, 7L), (only.Chips[0].Value, only.Levels[0].Small));
        await db.Database.EnsureDeletedAsync();
    }

    /// <summary>Medio euro de entrada, con las dos mesas de serie: cada céntimo tiene que aparecer en el grupo.</summary>
    [Theory]
    [InlineData(PayoutMode.Cash, false), InlineData(PayoutMode.Cash, true)]
    [InlineData(PayoutMode.TopPercent, false), InlineData(PayoutMode.TopPercent, true)]
    [InlineData(PayoutMode.WinnerTakesAll, false), InlineData(PayoutMode.WinnerTakesAll, true)]
    public async Task Partida_de_medio_euro(PayoutMode mode, bool small)
    {
        var c = api.Client($"medio-{Guid.NewGuid():N}@test.local");
        var t = await c.Post("/api/tricounts", new CreateTricountRequest("Medio euro", "Ana")).Ok<TricountDto>();
        foreach (var n in new[] { "Berto", "Carla" }) t = await c.Post($"/api/tricounts/{t.Id}/people", new PersonRequest(n)).Ok<TricountDto>();
        var p = t.People.Select(x => x.Id).ToArray();
        var stack = small ? 1000 : 5000;
        var game = await c.Post($"/api/tricounts/{t.Id}/games", new CreateGameRequest("Medio", [.. p], mode, 50, 50,
            small ? Defaults.SmallChips() : Defaults.Chips(), small ? Defaults.SmallLevels() : Defaults.Levels(), mode == PayoutMode.TopPercent ? [70, 30] : null)).Ok<GameDto>();
        Assert.Equal((stack, stack, 150L), (game.StartingStack, game.RebuyChips, game.PotCents));
        await c.Post($"/api/games/{game.Id}/players/{p[1]}/rebuy", new RebuyRequest(1)).Ok<GameActionResult>();

        FinishRequest end;
        if (mode == PayoutMode.Cash)
            // 4 stacks en la mesa, repartidos con la ficha más pequeña: 1 ficha no llega a medio céntimo.
            end = new FinishRequest([new(p[0], stack / 200), new(p[1], 4 * stack - stack / 200 - stack / 3 / 25 * 25), new(p[2], stack / 3 / 25 * 25)], null);
        else
        {
            await c.Post($"/api/games/{game.Id}/players/{p[0]}/out", new OutRequest(null)).Ok<GameActionResult>();
            await c.Post($"/api/games/{game.Id}/players/{p[1]}/out", new OutRequest(null)).Ok<GameActionResult>();
            end = new FinishRequest(null, null);
        }
        var done = await c.Post($"/api/games/{game.Id}/finish", end).Ok<GameActionResult>();
        Assert.Equal(200, done.Game.Players.Sum(x => x.PayoutCents));
        if (mode == PayoutMode.TopPercent) Assert.Equal([0L, 60L, 140L], p.Select(id => done.Game.Players.Single(x => x.PersonId == id).PayoutCents!.Value));
        var after = await c.GetAsync($"/api/tricounts/{t.Id}").Ok<TricountDto>();
        Assert.Equal(0, after.People.Sum(x => x.BalanceCents));
        Assert.Contains(after.People, x => x.BalanceCents != 0);
    }
}
