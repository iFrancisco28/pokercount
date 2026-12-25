using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using Poker.Api.Data;
using Poker.Api.Domain;

namespace Poker.Api.Api;

public static class TricountEndpoints
{
    public static void MapTricountEndpoints(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/tricounts").WithTags("Tricounts").RequireAuthorization();

        g.MapGet("/", async (bool? deleted, AppDbContext db, Access access) =>
        {
            var email = access.Email;
            var mine = await db.People.Where(p => p.AccountEmail == email).ToListAsync();
            var ids = mine.Select(p => p.TricountId).ToList();
            var tricounts = await db.Tricounts.IgnoreQueryFilters()
                .Where(t => ids.Contains(t.Id) && t.IsDeleted == (deleted ?? false))
                .Select(t => new { t.Id, t.Name, t.IsDeleted, People = t.People.Count(p => !p.IsDeleted && !p.IsGuest) })
                .ToListAsync();
            var myIds = mine.Select(p => p.Id).ToList();
            var balances = await ActiveLines(db).Where(l => myIds.Contains(l.PersonId))
                .GroupBy(l => l.PersonId).Select(x => new { x.Key, Sum = x.Sum(l => l.AmountCents) })
                .ToDictionaryAsync(x => x.Key, x => x.Sum);
            return tricounts.OrderBy(t => t.Name).Select(t =>
            {
                var me = mine.First(p => p.TricountId == t.Id);
                return new TricountSummaryDto(t.Id, t.Name, me.Id, me.Name, balances.GetValueOrDefault(me.Id), t.People, t.IsDeleted);
            }).ToList();
        }).WithName("ListTricounts");

        g.MapPost("/", async (CreateTricountRequest req, AppDbContext db, Access access) =>
        {
            var email = access.Email;
            var tricount = new Tricount { Name = Clean(req.Name, 100, "nombre del grupo"), CreatedByAccount = email, InviteCode = NewInviteCode() };
            db.Tricounts.Add(tricount);
            db.People.Add(new Person { TricountId = tricount.Id, Name = Clean(req.MyName, 60, "tu nombre"), AccountEmail = email });
            db.Profiles.AddRange(Defaults.Profiles(tricount.Id));
            await db.SaveChangesAsync();
            return await Detail(db, access, tricount.Id);
        }).WithName("CreateTricount");

        g.MapGet("/{id:guid}", (Guid id, AppDbContext db, Access access) => Detail(db, access, id)).WithName("GetTricount");

        g.MapPut("/{id:guid}", async (Guid id, RenameRequest req, AppDbContext db, Access access) =>
        {
            await access.Manager(id);
            var t = await db.Tricounts.FirstAsync(t => t.Id == id);
            t.Name = Clean(req.Name, 100, "nombre del grupo");
            await db.SaveChangesAsync();
            return await Detail(db, access, id);
        }).WithName("RenameTricount");

        g.MapDelete("/{id:guid}", async (Guid id, AppDbContext db, Access access, ChangeNotifier notify) =>
        {
            await access.Manager(id);
            (await db.Tricounts.FirstAsync(t => t.Id == id)).IsDeleted = true;
            await db.SaveChangesAsync();
            await notify.Group(id, "borrado", "Se puede recuperar desde la lista de grupos.");
            return Results.NoContent();
        }).WithName("DeleteTricount");

        g.MapPost("/{id:guid}/restore", async (Guid id, AppDbContext db, Access access, ChangeNotifier notify) =>
        {
            await access.Manager(id, includeDeletedTricount: true);
            (await db.Tricounts.IgnoreQueryFilters().FirstAsync(t => t.Id == id)).IsDeleted = false;
            await db.SaveChangesAsync();
            await notify.Group(id, "recuperado", "Vuelve a estar en tu lista.");
            return await Detail(db, access, id);
        }).WithName("RestoreTricount");

        g.MapPost("/{id:guid}/invite", async (Guid id, AppDbContext db, Access access) =>
        {
            await access.Manager(id);
            (await db.Tricounts.FirstAsync(t => t.Id == id)).InviteCode = NewInviteCode();
            await db.SaveChangesAsync();
            return await Detail(db, access, id);
        }).WithName("RegenerateInvite");

        // A quién se deja a cero primero al repartir los pagos.
        g.MapPut("/{id:guid}/priority", async (Guid id, PriorityRequest req, AppDbContext db, Access access) =>
        {
            await access.Member(id);
            if (req.PersonId is { } personId) await access.PersonIn(id, personId);
            (await db.Tricounts.FirstAsync(t => t.Id == id)).PriorityPersonId = req.PersonId;
            await db.SaveChangesAsync();
            return await Detail(db, access, id);
        }).WithName("SetPriority");

        // ---------- Personas ----------
        g.MapPost("/{id:guid}/people", async (Guid id, PersonRequest req, AppDbContext db, Access access) =>
        {
            await access.Member(id);
            var name = Clean(req.Name, 60, "nombre");
            var guest = req.IsGuest == true;
            // El invitado que vuelve es el mismo de la otra vez; y si se le añade como persona, pasa a ser del grupo.
            if (await db.People.FirstOrDefaultAsync(p => p.TricountId == id && p.Name.ToLower() == name.ToLower()) is { } known)
                known.IsGuest = known.IsGuest ? guest : throw new DomainException("Ya hay una persona con ese nombre.");
            else db.People.Add(new Person { TricountId = id, Name = name, IsGuest = guest });
            await db.SaveChangesAsync();
            return await Detail(db, access, id);
        }).WithName("AddPerson");

        g.MapPut("/{id:guid}/people/{personId:guid}", async (Guid id, Guid personId, PersonRequest req, AppDbContext db, Access access) =>
        {
            var rights = await access.Rights(id);
            var person = await access.PersonIn(id, personId);
            EnsureEditable(rights, person);
            person.Name = Clean(req.Name, 60, "nombre");
            if (req.IsGuest == true && person.AccountEmail is not null) throw new DomainException("Entra con su cuenta: quítasela antes de dejarla como invitada.");
            person.IsGuest = req.IsGuest ?? person.IsGuest;
            await db.SaveChangesAsync();
            return await Detail(db, access, id);
        }).WithName("RenamePerson");

        g.MapDelete("/{id:guid}/people/{personId:guid}", async (Guid id, Guid personId, AppDbContext db, Access access) =>
        {
            var rights = await access.Rights(id);
            var person = await access.PersonIn(id, personId);
            EnsureEditable(rights, person);
            var balance = await ActiveLines(db).Where(l => l.PersonId == personId).SumAsync(l => l.AmountCents);
            if (balance != 0) throw new DomainException("Solo se puede borrar a alguien con el saldo a cero.");
            if (await db.GamePlayers.AnyAsync(p => p.PersonId == personId && db.Games.Any(g => g.Id == p.GameId && g.Status != GameStatus.Finished)))
                throw new DomainException("Está jugando una partida abierta.");
            person.IsDeleted = true;
            person.AccountEmail = null;
            await db.SaveChangesAsync();
            return await Detail(db, access, id);
        }).WithName("DeletePerson");

        g.MapPost("/{id:guid}/people/{personId:guid}/restore", async (Guid id, Guid personId, AppDbContext db, Access access) =>
        {
            var rights = await access.Rights(id);
            var person = await db.People.IgnoreQueryFilters().FirstOrDefaultAsync(p => p.Id == personId && p.TricountId == id)
                         ?? throw new NotFoundException("No existe esa persona.");
            EnsureEditable(rights, person);
            person.IsDeleted = false;
            await db.SaveChangesAsync();
            return await Detail(db, access, id);
        }).WithName("RestorePerson");

        // Quitar la cuenta de una persona: alguien eligió la que no era, o ya no tiene que entrar. Sus deudas y partidas se quedan.
        g.MapPost("/{id:guid}/people/{personId:guid}/unlink", async (Guid id, Guid personId, AppDbContext db, Access access) =>
        {
            var me = await access.Manager(id);
            var person = await access.PersonIn(id, personId);
            if (person.Id == me.Id) throw new DomainException("Esa persona eres tú. Para salir del grupo, elige antes otra persona o borra tu cuenta.");
            person.AccountEmail = null;
            await db.SaveChangesAsync();
            return await Detail(db, access, id);
        }).WithName("UnlinkPerson");

        // Cambiar quién eres en este tricount.
        g.MapPost("/{id:guid}/me", async (Guid id, ChooseMeRequest req, AppDbContext db, Access access) =>
        {
            var me = await access.Manager(id);
            var target = await access.PersonIn(id, req.PersonId);
            if (target.Id == me.Id) return await Detail(db, access, id);
            if (target.AccountEmail is not null) throw new DomainException("Esa persona ya está vinculada a otra cuenta.");
            me.AccountEmail = null;
            target.AccountEmail = access.Email;
            target.IsGuest = false;
            await db.SaveChangesAsync();
            return await Detail(db, access, id);
        }).WithName("ChooseMe");

        // ---------- Invitaciones (sin ser miembro todavía) ----------
        var inv = app.MapGroup("/api/invites").WithTags("Invites").RequireAuthorization();

        inv.MapGet("/{code}", async (string code, AppDbContext db, Access access) =>
        {
            var email = access.Email;
            var t = await db.Tricounts.Include(t => t.People).FirstOrDefaultAsync(t => t.InviteCode == code)
                    ?? throw new NotFoundException("El enlace de invitación no es válido o se ha anulado.");
            return new InviteDto(t.Id, t.Name, t.People.Any(p => p.AccountEmail == email),
                t.People.Where(p => !p.IsDeleted).OrderBy(p => p.IsGuest).ThenBy(p => p.Name)
                    .Select(p => new InvitePersonDto(p.Id, p.Name, p.AccountEmail is not null, p.AccountEmail == email, p.IsGuest)).ToList());
        }).WithName("GetInvite");

        inv.MapPost("/{code}/join", async (string code, JoinRequest req, AppDbContext db, Access access) =>
        {
            var email = access.Email;
            var t = await db.Tricounts.FirstOrDefaultAsync(t => t.InviteCode == code)
                    ?? throw new NotFoundException("El enlace de invitación no es válido o se ha anulado.");
            if (await db.People.AnyAsync(p => p.TricountId == t.Id && p.AccountEmail == email))
                return await Detail(db, access, t.Id);

            if (req.PersonId is { } pid)
            {
                var person = await db.People.FirstOrDefaultAsync(p => p.Id == pid && p.TricountId == t.Id)
                             ?? throw new DomainException("Esa persona no está en este grupo.");
                if (person.AccountEmail is not null) throw new DomainException("Esa persona ya está vinculada a otra cuenta.");
                person.AccountEmail = email;
                person.IsGuest = false;
            }
            else
            {
                var name = Clean(req.NewName, 60, "tu nombre");
                if (await db.People.AnyAsync(p => p.TricountId == t.Id && p.Name.ToLower() == name.ToLower()))
                    throw new DomainException("Ya hay una persona con ese nombre: elígela en la lista.");
                db.People.Add(new Person { TricountId = t.Id, Name = name, AccountEmail = email });
            }
            await db.SaveChangesAsync();
            return await Detail(db, access, t.Id);
        }).WithName("JoinTricount");
    }

    internal static IQueryable<MovementLine> ActiveLines(AppDbContext db) =>
        db.MovementLines.Where(l => db.Movements.Any(m => m.Id == l.MovementId));

    internal static async Task<TricountDto> Detail(AppDbContext db, Access access, Guid id)
    {
        var rights = await access.Rights(id);
        var me = rights.Me;
        var t = await db.Tricounts.FirstAsync(t => t.Id == id);
        var people = await db.People.IgnoreQueryFilters().Where(p => p.TricountId == id).OrderBy(p => p.Name).ToListAsync();
        var lines = await ActiveLines(db).Where(l => l.TricountId == id).ToListAsync();
        var balances = Settlement.Balances(people.Select(p => p.Id), lines);
        var transfers = Settlement.SuggestTransfers(balances, t.PriorityPersonId)
            .Select(x => new TransferDto(x.FromPersonId, x.ToPersonId, x.AmountCents)).ToList();
        return new TricountDto(t.Id, t.Name, t.InviteCode, me.Id,
            people.Select(p => new PersonDto(p.Id, p.Name, p.AccountEmail is not null, p.Id == me.Id, balances[p.Id], p.IsDeleted, p.IsGuest, rights.CanEdit(p))).ToList(),
            transfers, t.PriorityPersonId, rights.Manages);
    }

    private static void EnsureEditable(Rights rights, Person p)
    {
        if (!rights.CanEdit(p)) throw new ForbiddenException("A esta persona solo la puede cambiar ella misma o quien creó el grupo.");
    }

    internal static string Clean(string? value, int max, string what)
    {
        var v = value?.Trim();
        if (string.IsNullOrEmpty(v)) throw new DomainException($"Falta el {what}.");
        if (v.Length > max) throw new DomainException($"El {what} es demasiado largo (máx. {max}).");
        return v;
    }

    private static string NewInviteCode() =>
        Convert.ToBase64String(RandomNumberGenerator.GetBytes(12)).Replace('+', '-').Replace('/', '_');
}
