using Microsoft.EntityFrameworkCore;
using Poker.Api.Data;
using Poker.Api.Domain;

namespace Poker.Api.Api;

/// <summary>Perfiles de mesa (fichas con sus ciegas) o de premios guardados en el tricount para copiarlos a una partida.</summary>
public static class ProfileEndpoints
{
    private const int MaxProfiles = 100;

    public static void MapProfileEndpoints(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/tricounts/{id:guid}/profiles").WithTags("Profiles").RequireAuthorization();

        g.MapGet("/", async (Guid id, AppDbContext db, Access access) =>
        {
            var rights = await access.Rights(id);
            var list = await db.Profiles.Where(p => p.TricountId == id).OrderBy(p => p.Kind).ThenBy(p => p.Name).ToListAsync();
            return list.Select(p => ToDto(p, rights.CanEdit(p))).ToList();
        }).WithName("ListProfiles");

        g.MapPost("/", async (Guid id, ProfileRequest req, AppDbContext db, Access access) =>
        {
            await access.Member(id);
            if (await db.Profiles.CountAsync(p => p.TricountId == id) >= MaxProfiles) throw new DomainException($"Como mucho {MaxProfiles} perfiles por grupo.");
            var profile = new Profile { TricountId = id, Name = "" };
            Apply(profile, req);
            db.Profiles.Add(profile);
            await db.SaveChangesAsync();
            return ToDto(profile, true);
        }).WithName("CreateProfile");

        g.MapPut("/{profileId:guid}", async (Guid id, Guid profileId, ProfileRequest req, AppDbContext db, Access access) =>
        {
            var profile = await Editable(db, access, id, profileId);
            Apply(profile, req);
            await db.SaveChangesAsync();
            return ToDto(profile, true);
        }).WithName("UpdateProfile");

        g.MapDelete("/{profileId:guid}", async (Guid id, Guid profileId, AppDbContext db, Access access) =>
        {
            var profile = await Editable(db, access, id, profileId);
            profile.IsDeleted = true;
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).WithName("DeleteProfile");

        app.MapPost("/api/blinds/generate", (GenerateBlindsRequest r) =>
                Clock.Generate(r.StartBig, r.Factor, r.Minutes, r.Count, r.WithAnte, r.BreakEvery, r.BreakMinutes))
            .WithTags("Profiles").WithName("GenerateBlinds").RequireAuthorization();
    }

    private static async Task<Profile> Editable(AppDbContext db, Access access, Guid id, Guid profileId)
    {
        var rights = await access.Rights(id);
        var profile = await db.Profiles.FirstOrDefaultAsync(p => p.Id == profileId && p.TricountId == id) ?? throw new NotFoundException("No existe ese perfil.");
        return rights.CanEdit(profile) ? profile : throw new ForbiddenException("Este perfil solo lo puede cambiar quien lo creó. Puedes duplicarlo y cambiar la copia.");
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
            case ProfileKind.Table:
                GameRules.ValidateChips(req.Chips);
                p.Chips = req.Chips!;
                Clock.ValidateLevels(req.Levels);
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

    private static ProfileDto ToDto(Profile p, bool canEdit) => new(p.Id, p.Kind, p.Name, p.Chips, p.Levels, p.PayoutMode, p.PrizePercents, canEdit);
}
