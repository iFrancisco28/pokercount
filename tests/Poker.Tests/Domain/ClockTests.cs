using Poker.Api.Domain;

namespace Poker.Tests.Domain;

public class ClockTests
{
    private static readonly DateTimeOffset T0 = new(2026, 12, 20, 20, 0, 0, TimeSpan.Zero);

    private static Game NewGame() => new()
    {
        Name = "Reloj",
        StartedAt = T0,
        Levels =
        [
            new BlindLevel { Small = 25, Big = 50, Minutes = 10 },
            new BlindLevel { Small = 50, Big = 100, Minutes = 20 },
            new BlindLevel { Minutes = 5 }, // descanso
            new BlindLevel { Small = 100, Big = 200, Minutes = 15 },
        ],
    };

    [Fact]
    public void Al_empezar_esta_en_el_nivel_1_y_conoce_todos_los_cambios()
    {
        var s = Clock.State(NewGame(), T0);
        Assert.Equal(0, s.LevelIndex);
        Assert.Equal(600, s.RemainingSeconds);
        Assert.Equal(T0.AddMinutes(10), s.NextChangeAt);
        Assert.Equal([T0.AddMinutes(10), T0.AddMinutes(30), T0.AddMinutes(35)], s.UpcomingChanges);
    }

    [Fact]
    public void Calcula_el_nivel_por_el_tiempo_pasado()
    {
        var s = Clock.State(NewGame(), T0.AddMinutes(31));
        Assert.Equal(2, s.LevelIndex);
        Assert.True(NewGame().Levels[2].IsBreak);
        Assert.Equal(240, s.RemainingSeconds!.Value, 3);
    }

    [Fact]
    public void El_ultimo_nivel_dura_hasta_que_se_termina()
    {
        var s = Clock.State(NewGame(), T0.AddHours(5));
        Assert.Equal(3, s.LevelIndex);
        Assert.Null(s.RemainingSeconds);
        Assert.Null(s.NextChangeAt);
        Assert.Empty(s.UpcomingChanges);
    }

    [Fact]
    public void Las_pausas_no_cuentan()
    {
        var g = NewGame();
        GameRules.Pause(g, T0.AddMinutes(5));
        var paused = Clock.State(g, T0.AddMinutes(50));
        Assert.True(paused.IsPaused);
        Assert.Equal(0, paused.LevelIndex);
        Assert.Equal(300, paused.ElapsedSeconds, 3);
        Assert.Null(paused.NextChangeAt);

        GameRules.Resume(g, T0.AddMinutes(50));
        var resumed = Clock.State(g, T0.AddMinutes(50));
        Assert.Equal(T0.AddMinutes(55), resumed.NextChangeAt);
    }

    [Fact]
    public void Saltar_de_nivel_mueve_la_hora_de_inicio()
    {
        var g = NewGame();
        var now = T0.AddMinutes(3);
        GameRules.ShiftLevel(g, 1, now);
        var s = Clock.State(g, now);
        Assert.Equal(1, s.LevelIndex);
        Assert.Equal(1200, s.RemainingSeconds!.Value, 3);

        GameRules.ShiftLevel(g, -1, now);
        Assert.Equal(0, Clock.State(g, now).LevelIndex);
    }

    [Fact]
    public void Saltar_de_nivel_en_pausa_sigue_en_pausa()
    {
        var g = NewGame();
        GameRules.Pause(g, T0.AddMinutes(2));
        var now = T0.AddMinutes(40);
        GameRules.ShiftLevel(g, 1, now);
        var s = Clock.State(g, now.AddMinutes(30));
        Assert.True(s.IsPaused);
        Assert.Equal(1, s.LevelIndex);
        Assert.Equal(1200, s.RemainingSeconds!.Value, 3);
    }

    [Fact]
    public void Editar_la_duracion_recalcula_el_siguiente_cambio()
    {
        var g = NewGame();
        g.Levels[0].Minutes = 30;
        Assert.Equal(T0.AddMinutes(30), Clock.State(g, T0.AddMinutes(12)).NextChangeAt);
    }

    [Fact]
    public void Generar_ciegas_que_escalan_con_descansos()
    {
        var levels = Clock.Generate(50, 1.5, 15, 8, withAnte: true, breakEvery: 4, breakMinutes: 10);
        Assert.Equal(9, levels.Count);
        Assert.True(levels[4].IsBreak);
        var blinds = levels.Where(l => !l.IsBreak).ToList();
        Assert.Equal(50, blinds[0].Big);
        Assert.All(blinds.Zip(blinds.Skip(1)), p => Assert.True(p.Second.Big > p.First.Big));
        Assert.All(blinds, l => Assert.Equal(l.Big / 2, l.Small));
        Assert.Equal(0, blinds[0].Ante);
        Assert.True(blinds[5].Ante > 0);
        Clock.ValidateLevels(levels);
        // Valores "de mesa" (1; 1,5; 2; 2,5; 3; 4; 5; 6; 7,5; 8 × 10ⁿ), siempre crecientes.
        Assert.Equal([25L, 40L, 60L, 80L], blinds.Take(4).Select(l => l.Small));
    }
}
