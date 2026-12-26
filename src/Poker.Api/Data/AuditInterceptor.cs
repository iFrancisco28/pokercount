using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Poker.Api.Auth;
using Poker.Api.Domain;

namespace Poker.Api.Data;

/// <summary>
/// Rellena el registro de cambios en cada SaveChanges: quién, cuándo, qué, la acción y el valor de antes y de después.
/// También impide borrar de verdad: los borrados se hacen marcando IsDeleted.
/// </summary>
public class AuditInterceptor(ICurrentUser user, TimeProvider time) : SaveChangesInterceptor
{
    /// <summary>Propiedades técnicas cuyo cambio no se anota.</summary>
    private static readonly HashSet<string> Ignored = [nameof(Game.LastNotifiedLevel), nameof(Game.Revision), nameof(Person.IsArchived)];

    public override InterceptionResult<int> SavingChanges(DbContextEventData eventData, InterceptionResult<int> result)
    {
        if (eventData.Context is AppDbContext db) AddEntries(db).GetAwaiter().GetResult();
        return result;
    }

    public override async ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData, InterceptionResult<int> result, CancellationToken ct = default)
    {
        if (eventData.Context is AppDbContext db) await AddEntries(db, ct);
        return result;
    }

    private async Task AddEntries(AppDbContext db, CancellationToken ct = default)
    {
        db.ChangeTracker.DetectChanges();
        var entries = db.ChangeTracker.Entries()
            .Where(e => e.Entity is ITricountScoped && e.State is EntityState.Added or EntityState.Modified or EntityState.Deleted)
            .ToList();
        if (entries.Count == 0) return;

        foreach (var e in entries.Where(e => e.State == EntityState.Deleted && e.Entity is ISoftDeletable))
            throw new InvalidOperationException($"{e.Entity.GetType().Name} no se borra de verdad: marca IsDeleted.");

        var account = user.Email ?? "sistema";
        var tricountIds = entries.Select(e => ((ITricountScoped)e.Entity).TricountId).Distinct().ToList();
        var people = user.Email is null
            ? new Dictionary<Guid, Guid>()
            : await db.People.AsNoTracking()
                .Where(p => p.AccountEmail == user.Email && tricountIds.Contains(p.TricountId))
                .ToDictionaryAsync(p => p.TricountId, p => p.Id, ct);
        // Tu persona puede estar creándose en este mismo guardado (al crear un tricount o al unirte).
        foreach (var added in db.ChangeTracker.Entries<Person>().Where(e => e.State == EntityState.Added && e.Entity.AccountEmail == user.Email))
            people.TryAdd(added.Entity.TricountId, added.Entity.Id);
        var now = time.GetUtcNow();

        foreach (var e in entries)
        {
            var entity = (ITricountScoped)e.Entity;
            AuditAction action;
            string? before = null, after = null;

            switch (e.State)
            {
                case EntityState.Added:
                    action = AuditAction.Create;
                    after = Snapshot(e, current: true);
                    break;
                case EntityState.Deleted:
                    action = AuditAction.Delete;
                    before = Snapshot(e, current: false);
                    break;
                default:
                    var changed = e.Properties.Where(p => p.IsModified && !Ignored.Contains(p.Metadata.Name)
                        && !Equals(Serialize(p.OriginalValue), Serialize(p.CurrentValue))).ToList();
                    if (changed.Count == 0) continue;
                    var deleted = changed.FirstOrDefault(p => p.Metadata.Name == nameof(ISoftDeletable.IsDeleted));
                    action = deleted is null ? AuditAction.Edit : (bool)deleted.CurrentValue! ? AuditAction.Delete : AuditAction.Restore;
                    before = JsonSerializer.Serialize(changed.ToDictionary(p => p.Metadata.Name, p => p.OriginalValue), AppDbContext.Json);
                    after = JsonSerializer.Serialize(changed.ToDictionary(p => p.Metadata.Name, p => p.CurrentValue), AppDbContext.Json);
                    break;
            }

            db.AuditEntries.Add(new AuditEntry
            {
                TricountId = entity.TricountId,
                At = now,
                Account = account,
                PersonId = people.TryGetValue(entity.TricountId, out var pid) ? pid : null,
                EntityType = e.Metadata.ClrType.Name,
                EntityId = entity.Id,
                Action = action,
                Before = before,
                After = after,
            });
        }
    }

    private static string Snapshot(EntityEntry e, bool current) =>
        JsonSerializer.Serialize(e.Properties.Where(p => !Ignored.Contains(p.Metadata.Name)).ToDictionary(p => p.Metadata.Name, p => current ? p.CurrentValue : p.OriginalValue), AppDbContext.Json);

    private static string Serialize(object? value) => JsonSerializer.Serialize(value, AppDbContext.Json);
}
