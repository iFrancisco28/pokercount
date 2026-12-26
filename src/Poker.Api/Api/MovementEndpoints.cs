using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Poker.Api.Data;
using Poker.Api.Domain;

namespace Poker.Api.Api;

public static class MovementEndpoints
{
    public static void MapMovementEndpoints(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/tricounts/{id:guid}").WithTags("Movements").RequireAuthorization();

        g.MapGet("/movements", async (Guid id, bool? includeDeleted, AppDbContext db, Access access) =>
        {
            var rights = await access.Rights(id);
            var query = (includeDeleted ?? false) ? db.Movements.IgnoreQueryFilters() : db.Movements;
            var movements = await query.Include(m => m.Lines).Where(m => m.TricountId == id)
                .OrderByDescending(m => m.Date).ThenByDescending(m => m.CreatedAt).ToListAsync();
            var gameIds = movements.Where(m => m.GameId is not null).Select(m => m.GameId!.Value).ToList();
            var names = await db.Games.IgnoreQueryFilters().Where(x => gameIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.Name);
            return movements.Select(m => ToDto(m, m.GameId is { } gid ? names.GetValueOrDefault(gid) : null, rights.CanEdit(m))).ToList();
        }).WithName("ListMovements");

        g.MapPost("/movements", async (Guid id, MovementRequest req, AppDbContext db, Access access, ChangeNotifier notify) =>
        {
            var rights = await access.Rights(id);
            // El envío ya había llegado y el móvil no se enteró: no se apunta otra vez, pero si entre medias se corrigió algo, manda lo último.
            if (req.Id is { } sent && await db.Movements.IgnoreQueryFilters().Include(m => m.Lines)
                    .FirstOrDefaultAsync(m => m.Id == sent && m.TricountId == id && (m.Type == MovementType.Debt || m.Type == MovementType.Reimbursement)) is { } already)
                return already.IsDeleted || !rights.CanEdit(already) ? ToDto(already, null, rights.CanEdit(already)) : await Change(already, req, rights, db, access, notify);
            var movement = new Movement { TricountId = id, Id = NewId(req.Id) };
            await Apply(movement, req, rights.Me, access);
            db.Movements.Add(movement);
            await db.SaveChangesAsync();
            await notify.Movement(movement, "apuntado");
            return ToDto(movement, null, true);
        }).WithName("CreateMovement");

        g.MapPut("/movements/{movementId:guid}", async (Guid id, Guid movementId, MovementRequest req, AppDbContext db, Access access, ChangeNotifier notify) =>
        {
            var rights = await access.Rights(id);
            var movement = await Find(db, id, movementId);
            if (movement.Type == MovementType.Game) throw new DomainException("Los movimientos de partida se corrigen desde la partida.");
            if (movement.IsShared) throw new DomainException("Esto es un gasto repartido: actualiza la app para cambiarlo.");
            EnsureEditable(rights, movement);
            return await Change(movement, req, rights, db, access, notify);
        }).WithName("UpdateMovement");

        g.MapDelete("/movements/{movementId:guid}", async (Guid id, Guid movementId, AppDbContext db, Access access, ChangeNotifier notify) =>
        {
            var rights = await access.Rights(id);
            var movement = await Find(db, id, movementId);
            if (movement.Type == MovementType.Game) throw new DomainException("Para quitar una partida, borra la partida.");
            EnsureEditable(rights, movement);
            movement.IsDeleted = true;
            await db.SaveChangesAsync();
            await notify.Movement(movement, "borrado");
            return Results.NoContent();
        }).WithName("DeleteMovement");

        g.MapPost("/movements/{movementId:guid}/restore", async (Guid id, Guid movementId, AppDbContext db, Access access, ChangeNotifier notify) =>
        {
            var rights = await access.Rights(id);
            var movement = await db.Movements.IgnoreQueryFilters().Include(m => m.Lines)
                .FirstOrDefaultAsync(m => m.Id == movementId && m.TricountId == id) ?? throw new NotFoundException("No existe ese movimiento.");
            if (movement.Type == MovementType.Game) throw new DomainException("Para recuperar una partida, recupera la partida.");
            EnsureEditable(rights, movement);
            movement.IsDeleted = false;
            await db.SaveChangesAsync();
            await notify.Movement(movement, "recuperado");
            return ToDto(movement, null, true);
        }).WithName("RestoreMovement");

        // ---------- Registro de cambios (solo lectura) ----------
        g.MapGet("/audit", async (Guid id, int? skip, int? take, AppDbContext db, Access access) =>
        {
            await access.Member(id);
            var names = await db.People.IgnoreQueryFilters().Where(p => p.TricountId == id).ToDictionaryAsync(p => p.Id, p => p.Name);
            var entries = await db.AuditEntries.Where(a => a.TricountId == id)
                .OrderByDescending(a => a.At).ThenByDescending(a => a.Id)
                .Skip(Math.Max(0, skip ?? 0)).Take(Math.Clamp(take ?? 50, 1, 200)).ToListAsync();
            var ids = entries.Select(a => a.EntityId).Distinct().ToList();
            var subjects = await db.MovementLines.IgnoreQueryFilters().Where(l => ids.Contains(l.Id)).Select(l => new { l.Id, l.PersonId })
                .Union(db.GamePlayers.IgnoreQueryFilters().Where(p => ids.Contains(p.Id)).Select(p => new { p.Id, p.PersonId }))
                .ToDictionaryAsync(x => x.Id, x => names.GetValueOrDefault(x.PersonId));
            foreach (var x in await db.Games.IgnoreQueryFilters().Where(x => ids.Contains(x.Id)).Select(x => new { x.Id, x.Name }).ToListAsync()) subjects[x.Id] = x.Name;
            foreach (var x in await db.Profiles.IgnoreQueryFilters().Where(x => ids.Contains(x.Id)).Select(x => new { x.Id, x.Name }).ToListAsync()) subjects[x.Id] = x.Name;
            foreach (var x in await db.Movements.IgnoreQueryFilters().Where(x => ids.Contains(x.Id)).Select(x => new { x.Id, x.Description }).ToListAsync()) subjects[x.Id] = x.Description;
            foreach (var x in names) subjects[x.Key] = x.Value;
            // Los correos no salen: a los demás les basta con saber qué persona fue. Se guardan solo para poder investigar un problema.
            return entries.Select(a => new AuditEntryDto(a.Id, a.At, a.PersonId,
                a.PersonId is { } pid ? names.GetValueOrDefault(pid) : null, a.EntityType, a.EntityId, subjects.GetValueOrDefault(a.EntityId), a.Action, HideEmails(a.Before), HideEmails(a.After))).ToList();
        }).WithName("ListAudit");
    }

    private static async Task<MovementDto> Change(Movement movement, MovementRequest req, Rights rights, AppDbContext db, Access access, ChangeNotifier notify)
    {
        var before = await notify.Describe(movement);
        var peopleBefore = movement.Lines.Select(l => l.PersonId).ToList();
        // Las líneas se editan en su sitio para no borrar nada.
        var sorted = movement.Lines.OrderBy(l => l.AmountCents).ToList();
        var (from, to) = movement.Type == MovementType.Debt ? (sorted[0], sorted[^1]) : (sorted[^1], sorted[0]);
        await Apply(movement, req, rights.Me, access, from, to);
        if (db.ChangeTracker.HasChanges()) // guardar sin haber tocado nada no molesta a nadie
        {
            await db.SaveChangesAsync();
            await notify.Movement(movement, "cambiado", before, peopleBefore);
        }
        return ToDto(movement, null, true);
    }

    private static string? HideEmails(string? json)
    {
        if (json is null || JsonNode.Parse(json) is not JsonObject o) return json;
        var linked = o.FirstOrDefault(p => p.Key.Equals(nameof(Person.AccountEmail), StringComparison.OrdinalIgnoreCase));
        if (linked.Key is not null)
        {
            o.Remove(linked.Key);
            o["Linked"] = linked.Value is not null;
        }
        foreach (var key in o.Select(p => p.Key).Where(k => k is nameof(Tricount.CreatedByAccount) or nameof(Tricount.InviteCode)).ToList()) o.Remove(key);
        return o.ToJsonString();
    }

    internal static void EnsureEditable(Rights rights, Movement m)
    {
        if (!rights.CanEdit(m)) throw new ForbiddenException("Esto solo lo pueden cambiar quien lo apuntó y las personas que salen en él.");
    }

    internal static async Task<Movement> Find(AppDbContext db, Guid tricountId, Guid movementId) =>
        await db.Movements.Include(m => m.Lines).FirstOrDefaultAsync(m => m.Id == movementId && m.TricountId == tricountId)
        ?? throw new NotFoundException("No existe ese movimiento.");

    private static async Task Apply(Movement m, MovementRequest req, Person me, Access access,
        MovementLine? fromLine = null, MovementLine? toLine = null)
    {
        if (req.Type is not (MovementType.Debt or MovementType.Reimbursement)) throw new DomainException("Aquí solo van deudas y reembolsos.");
        EnsureAmount(req.AmountCents);
        if (req.FromPersonId == req.ToPersonId) throw new DomainException("Elige dos personas distintas.");
        await access.PersonIn(m.TricountId, req.FromPersonId);
        await access.PersonIn(m.TricountId, req.ToPersonId);
        if (req.RecordedByPersonId is { } rec) await access.PersonIn(m.TricountId, rec);

        m.Type = req.Type;
        Common(m, req.Description, req.Date, req.RecordedByPersonId ?? me.Id);
        // Deuda: From debe a To (From negativo). Reembolso: From paga a To (From positivo).
        var sign = req.Type == MovementType.Debt ? -1 : 1;
        fromLine ??= AddLine(m);
        toLine ??= AddLine(m);
        fromLine.PersonId = req.FromPersonId;
        fromLine.AmountCents = sign * req.AmountCents;
        toLine.PersonId = req.ToPersonId;
        toLine.AmountCents = -sign * req.AmountCents;
    }

    internal static void EnsureAmount(long cents)
    {
        if (cents <= 0) throw new DomainException("El importe debe ser mayor que 0.");
        if (cents > Expenses.MaxCents) throw new DomainException("El importe es demasiado grande.");
    }

    /// <summary>Lo que tienen igual las deudas, los reembolsos y los gastos.</summary>
    internal static void Common(Movement m, string? description, DateTimeOffset? date, Guid recordedBy)
    {
        description = description?.Trim();
        if (description?.Length > 80) throw new DomainException("El concepto es demasiado largo (máx. 80).");
        m.Description = string.IsNullOrEmpty(description) ? null : description;
        if (date is { } d && (d.Year < 2000 || d > DateTimeOffset.UtcNow.AddYears(1))) throw new DomainException("Revisa la fecha.");
        m.Date = date?.ToUniversalTime() ?? m.Date;
        m.RecordedByPersonId = recordedBy;
    }

    /// <summary>El que propone el móvil o, si no trae ninguno, uno nuevo.</summary>
    internal static Guid NewId(Guid? sent) => sent is { } id && id != Guid.Empty ? id : Guid.NewGuid();

    private static MovementLine AddLine(Movement m)
    {
        var line = new MovementLine { TricountId = m.TricountId, MovementId = m.Id };
        m.Lines.Add(line);
        return line;
    }

    internal static MovementDto ToDto(Movement m, string? gameName, bool canEdit) => new(m.Id, m.Type, m.Description, m.GameId, gameName, m.Date, m.CreatedAt,
        m.RecordedByPersonId, m.IsDeleted, m.Lines.Select(l => new MovementLineDto(l.PersonId, l.AmountCents)).ToList(), canEdit,
        !m.IsShared ? null : new ExpenseDto(m.PaidByPersonId!.Value, m.TotalCents!.Value, m.SplitMode!.Value,
            [.. m.Shares.Select(s => new ExpenseShareDto(s.PersonId, s.Weight, s.AmountCents))], m.Category, m.Currency, m.OriginalCents, m.Rate, m.PhotoAt));
}
