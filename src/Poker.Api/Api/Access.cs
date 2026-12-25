using Microsoft.EntityFrameworkCore;
using Poker.Api.Auth;
using Poker.Api.Data;
using Poker.Api.Domain;

namespace Poker.Api.Api;

public class NotFoundException(string message) : Exception(message);
public class ForbiddenException(string message) : Exception(message);

/// <summary>
/// Lo que puede tocar alguien en un grupo: lo que ha creado o donde participa. El administrador, todo.
/// Ver, ve todo cualquiera del grupo; y apuntar cosas nuevas también puede cualquiera.
/// </summary>
/// <param name="Manages">Lleva el grupo: su nombre, quién entra, borrarlo...</param>
/// <param name="Created">Lo que ha creado, según el registro de cambios.</param>
public record Rights(Person Me, bool IsAdmin, bool Manages, HashSet<Guid> Created)
{
    public bool CanEdit(Game g) => IsAdmin || g.CreatedByPersonId == Me.Id || g.Players.Any(p => p.PersonId == Me.Id);
    public bool CanEdit(Movement m) => IsAdmin || m.RecordedByPersonId == Me.Id || Created.Contains(m.Id) || m.Lines.Any(l => l.PersonId == Me.Id);
    public bool CanEdit(Profile p) => IsAdmin || Created.Contains(p.Id);
    /// <summary>A quien ya entra con su cuenta no lo toca quien lo añadió: solo él mismo o quien lleva el grupo.</summary>
    public bool CanEdit(Person p) => Manages || p.Id == Me.Id || (p.AccountEmail is null && Created.Contains(p.Id));
}

/// <summary>Comprueba quién puede ver y tocar cada cosa.</summary>
public class Access(AppDbContext db, ICurrentUser user, AuthOptions options)
{
    public string Email => user.Email ?? throw new ForbiddenException("Inicia sesión.");

    /// <summary>El correo sale de la cuenta de Google ya comprobada; el del administrador está en la configuración del servidor, no en el código.</summary>
    private bool IsAdmin => options.AdminEmail?.Trim().ToLowerInvariant() is { Length: > 0 } admin && Email == admin;

    /// <summary>Devuelve tu persona en el tricount o lanza 403/404. También el administrador tiene que ser del grupo: los ajenos no los ve.</summary>
    public async Task<Person> Member(Guid tricountId, bool includeDeletedTricount = false)
    {
        var email = Email;
        var query = includeDeletedTricount ? db.Tricounts.IgnoreQueryFilters() : db.Tricounts;
        if (!await query.AnyAsync(t => t.Id == tricountId))
            throw new NotFoundException("No existe ese grupo.");
        return await db.People.FirstOrDefaultAsync(p => p.TricountId == tricountId && p.AccountEmail == email)
               ?? throw new ForbiddenException("No perteneces a este grupo.");
    }

    public async Task<Rights> Rights(Guid tricountId, bool includeDeletedTricount = false)
    {
        var me = await Member(tricountId, includeDeletedTricount);
        string[] types = [nameof(Movement), nameof(Profile), nameof(Person)];
        var created = await db.AuditEntries
            .Where(a => a.TricountId == tricountId && a.PersonId == me.Id && a.Action == AuditAction.Create && types.Contains(a.EntityType))
            .Select(a => a.EntityId).ToHashSetAsync();
        return new Rights(me, IsAdmin, await Manages(tricountId), created);
    }

    private async Task<bool> Manages(Guid tricountId) => (await ManagedAmong([tricountId])).Count > 0;

    /// <summary>De estos grupos, los que llevas tú: los que creaste. Si quien lo creó ya no está, cualquiera: si no, no podría llevarlo nadie.</summary>
    public async Task<HashSet<Guid>> ManagedAmong(List<Guid> tricountIds)
    {
        if (IsAdmin) return [.. tricountIds];
        var email = Email;
        return await db.Tricounts.IgnoreQueryFilters().Where(t => tricountIds.Contains(t.Id) && (t.CreatedByAccount == email
            || !db.People.Any(p => p.TricountId == t.Id && p.AccountEmail == t.CreatedByAccount))).Select(t => t.Id).ToHashSetAsync();
    }

    public async Task<Person> Manager(Guid tricountId, bool includeDeletedTricount = false)
    {
        var me = await Member(tricountId, includeDeletedTricount);
        return await Manages(tricountId) ? me : throw new ForbiddenException("Eso solo lo puede hacer quien creó el grupo.");
    }

    public async Task<Game> Game(Guid gameId, bool includeDeleted = false)
    {
        var query = includeDeleted ? db.Games.IgnoreQueryFilters() : db.Games;
        var game = await query.Include(g => g.Players).FirstOrDefaultAsync(g => g.Id == gameId)
                   ?? throw new NotFoundException("No existe esa partida.");
        await Member(game.TricountId);
        return game;
    }

    /// <summary>La partida, para cambiarla: solo quien la creó o la juega.</summary>
    public async Task<Game> EditableGame(Guid gameId, bool includeDeleted = false)
    {
        var game = await Game(gameId, includeDeleted);
        return await CanEdit(game) ? game : throw new ForbiddenException("Esta partida solo la pueden cambiar quien la creó y quienes la juegan.");
    }

    public async Task<bool> CanEdit(Game game) => new Rights(await Member(game.TricountId), IsAdmin, false, []).CanEdit(game);

    public async Task<Person> PersonIn(Guid tricountId, Guid personId) =>
        await db.People.FirstOrDefaultAsync(p => p.Id == personId && p.TricountId == tricountId)
        ?? throw new DomainException("Esa persona no está en este grupo.");
}
