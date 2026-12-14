using Microsoft.EntityFrameworkCore;
using Poker.Api.Auth;
using Poker.Api.Data;
using Poker.Api.Domain;

namespace Poker.Api.Api;

public class NotFoundException(string message) : Exception(message);
public class ForbiddenException(string message) : Exception(message);

/// <summary>Comprueba quién puede tocar cada cosa: cualquiera vinculado a una persona del tricount puede editarlo todo.</summary>
public class Access(AppDbContext db, ICurrentUser user)
{
    public string Email => user.Email ?? throw new ForbiddenException("Inicia sesión.");

    /// <summary>Devuelve tu persona en el tricount o lanza 403/404.</summary>
    public async Task<Person> Member(Guid tricountId, bool includeDeletedTricount = false)
    {
        var email = Email;
        var query = includeDeletedTricount ? db.Tricounts.IgnoreQueryFilters() : db.Tricounts;
        if (!await query.AnyAsync(t => t.Id == tricountId))
            throw new NotFoundException("No existe ese tricount.");
        return await db.People.FirstOrDefaultAsync(p => p.TricountId == tricountId && p.AccountEmail == email)
               ?? throw new ForbiddenException("No perteneces a este tricount.");
    }

    public async Task<Game> Game(Guid gameId, bool includeDeleted = false)
    {
        var query = includeDeleted ? db.Games.IgnoreQueryFilters() : db.Games;
        var game = await query.Include(g => g.Players).FirstOrDefaultAsync(g => g.Id == gameId)
                   ?? throw new NotFoundException("No existe esa partida.");
        await Member(game.TricountId);
        return game;
    }

    public async Task<Person> PersonIn(Guid tricountId, Guid personId) =>
        await db.People.FirstOrDefaultAsync(p => p.Id == personId && p.TricountId == tricountId)
        ?? throw new DomainException("Esa persona no está en este tricount.");
}
