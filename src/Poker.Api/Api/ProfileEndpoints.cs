using Microsoft.EntityFrameworkCore;
using Poker.Api.Data;
using Poker.Api.Domain;

namespace Poker.Api.Api;

/// <summary>Perfiles de fichas, ciegas o premios guardados en el tricount para copiarlos a una partida.</summary>
public static class ProfileEndpoints
{
    public static void MapProfileEndpoints(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/tricounts/{id:guid}/profiles").WithTags("Profiles").RequireAuthorization();

        g.MapGet("/", async (Guid id, AppDbContext db, Access access) =>
        {
            await access.Member(id);
            var list = await db.Profiles.Where(p => p.TricountId == id).OrderBy(p => p.Kind).ThenBy(p => p.Name).ToListAsync();
            return list.Select(ToDto).ToList();
        }).WithName("ListProfiles");

        g.MapPost("/", async (Guid id, ProfileRequest req, AppDbContext db, Access access) =>
        {
            await access.Member(id);
            var profile = new Profile { TricountId = id, Name = "" };
            Apply(profile, req);
            db.Profiles.Add(profile);
            await db.SaveChangesAsync();
            return ToDto(profile);
        }).WithName("CreateProfile");

        g.MapPut("/{profileId:guid}", async (Guid id, Guid profileId, ProfileRequest req, AppDbContext db, Access access) =>
        {
            await access.Member(id);
            var profile = await db.Profiles.FirstOrDefaultAsync(p => p.Id == profileId && p.TricountId == id)
                          ?? throw new NotFoundException("No existe ese perfil.");
            Apply(profile, req);
            await db.SaveChangesAsync();
            return ToDto(profile);
        }).WithName("UpdateProfile");

        g.MapDelete("/{profileId:guid}", async (Guid id, Guid profileId, AppDbContext db, Access access) =>
        {
            await access.Member(id);
            var profile = await db.Profiles.FirstOrDefaultAsync(p => p.Id == profileId && p.TricountId == id)
                          ?? throw new NotFoundException("No existe ese perfil.");
            profile.IsDeleted = true;
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).WithName("DeleteProfile");

        app.MapPost("/api/blinds/generate", (GenerateBlindsRequest r) =>
                Clock.Generate(r.StartBig, r.Factor, r.Minutes, r.Count, r.WithAnte, r.BreakEvery, r.BreakMinutes))
            .WithTags("Profiles").WithName("GenerateBlinds").RequireAuthorization();
    }

    private static void Apply(Profile p, ProfileRequest req)
    {
        p.Kind = req.Kind;
        p.Name = TricountEndpoints.Clean(req.Name, 60, "nombre del perfil");
        p.Chips = [];
        p.Levels = [];
        p.PrizePercents = [];
        switch (req.Kind)
        {
            case ProfileKind.Chips:
                GameRules.ValidateChips(req.Chips ?? []);
                p.Chips = req.Chips!;
                break;
            case ProfileKind.Blinds:
                Clock.ValidateLevels(req.Levels ?? []);
                p.Levels = req.Levels!;
                break;
            case ProfileKind.Prizes:
                p.PayoutMode = req.PayoutMode ?? PayoutMode.WinnerTakesAll;
                if (p.PayoutMode == PayoutMode.TopPercent)
                {
                    Payouts.ValidatePercents(req.PrizePercents ?? []);
                    p.PrizePercents = req.PrizePercents!;
                }
                break;
        }
    }

    private static ProfileDto ToDto(Profile p) => new(p.Id, p.Kind, p.Name, p.Chips, p.Levels, p.PayoutMode, p.PrizePercents);
}
