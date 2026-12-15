namespace Poker.Api.Domain;

/// <summary>Perfiles con los que nace cada tricount. Se pueden editar, borrar y crear más desde la app.</summary>
public static class Defaults
{
    /// <summary>Blanca 25, roja 50, verde 100, azul 500 y negra 1.000. Stack: 12 + 14 + 10 + 4 + 1 = 5.000 puntos.</summary>
    public static List<ChipColor> Chips() =>
    [
        new() { Color = "blanca", Value = 25, CountPerPlayer = 12 },
        new() { Color = "roja", Value = 50, CountPerPlayer = 14 },
        new() { Color = "verde", Value = 100, CountPerPlayer = 10 },
        new() { Color = "azul", Value = 500, CountPerPlayer = 4 },
        new() { Color = "negra", Value = 1000, CountPerPlayer = 1 },
    ];

    public const int LevelMinutes = 20;

    /// <summary>25/50 → 50/100 → 75/150 → 100/200 → 150/300 → 200/400 → 300/600 → 400/800 → 600/1.200 → 800/1.600.</summary>
    public static List<BlindLevel> Levels() =>
        new long[] { 25, 50, 75, 100, 150, 200, 300, 400, 600, 800 }
            .Select(small => new BlindLevel { Small = small, Big = small * 2, Minutes = LevelMinutes })
            .ToList();

    public static IEnumerable<Profile> Profiles(Guid tricountId) =>
    [
        new() { TricountId = tricountId, Kind = ProfileKind.Chips, Name = "Estándar (5.000)", Chips = Chips() },
        new() { TricountId = tricountId, Kind = ProfileKind.Blinds, Name = $"Estándar ({LevelMinutes} min)", Levels = Levels() },
        new() { TricountId = tricountId, Kind = ProfileKind.Prizes, Name = "Proporcional (casino, me voy cuando quiera)", PayoutMode = PayoutMode.Cash },
        new() { TricountId = tricountId, Kind = ProfileKind.Prizes, Name = "70 % / 30 %", PayoutMode = PayoutMode.TopPercent, PrizePercents = [70, 30] },
        new() { TricountId = tricountId, Kind = ProfileKind.Prizes, Name = "50 % / 30 % / 20 %", PayoutMode = PayoutMode.TopPercent, PrizePercents = [50, 30, 20] },
    ];
}
