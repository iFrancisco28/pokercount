using Microsoft.EntityFrameworkCore;
using Poker.Api.Data;
using Poker.Api.Domain;

namespace Poker.Api.Api;

/// <summary>Gastos e ingresos repartidos entre varios. Se borran y se recuperan como cualquier otro movimiento.</summary>
public static class ExpenseEndpoints
{
    /// <summary>La web la reduce antes de enviarla; las peticiones de más de 128 KB ni llegan aquí.</summary>
    private const int MaxPhotoBytes = 120 * 1024;
    /// <summary>La base de datos gratuita es pequeña y las cuentas importan más que las fotos.</summary>
    private const int MaxPhotosPerGroup = 300, MaxPhotos = 1500;

    public static void MapExpenseEndpoints(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/tricounts/{id:guid}/expenses").WithTags("Expenses").RequireAuthorization();

        g.MapPost("/", async (Guid id, ExpenseRequest req, AppDbContext db, Access access, ChangeNotifier notify) =>
        {
            var rights = await access.Rights(id);
            // Igual que en los movimientos: un envío repetido no se apunta dos veces y manda lo último que se escribió.
            if (req.Id is { } sent && await db.Movements.IgnoreQueryFilters().Include(m => m.Lines)
                    .FirstOrDefaultAsync(m => m.Id == sent && m.TricountId == id && (m.Type == MovementType.Expense || m.Type == MovementType.Income)) is { } already)
                return already.IsDeleted || !rights.CanEdit(already) ? MovementEndpoints.ToDto(already, null, rights.CanEdit(already)) : await Change(already, req, rights, db, notify);
            var movement = new Movement { TricountId = id, Id = MovementEndpoints.NewId(req.Id) };
            await Apply(movement, req, rights.Me, db);
            db.Movements.Add(movement);
            await db.SaveChangesAsync();
            await notify.Movement(movement, "apuntado");
            return MovementEndpoints.ToDto(movement, null, true);
        }).WithName("CreateExpense");

        g.MapPut("/{movementId:guid}", async (Guid id, Guid movementId, ExpenseRequest req, AppDbContext db, Access access, ChangeNotifier notify) =>
        {
            var rights = await access.Rights(id);
            return await Change(await Expense(db, rights, id, movementId), req, rights, db, notify);
        }).WithName("UpdateExpense");

        // ---------- Foto del tique ----------
        g.MapGet("/{movementId:guid}/photo", async (Guid id, Guid movementId, AppDbContext db, Access access) =>
        {
            await access.Member(id);
            var photo = await db.ReceiptPhotos.AsNoTracking().FirstOrDefaultAsync(p => p.MovementId == movementId && p.TricountId == id)
                        ?? throw new NotFoundException("No tiene foto.");
            return Results.File(photo.Bytes, "image/jpeg");
        }).ExcludeFromDescription();

        g.MapPut("/{movementId:guid}/photo", async (Guid id, Guid movementId, HttpRequest http, AppDbContext db, Access access, TimeProvider time) =>
        {
            var movement = await Expense(db, await access.Rights(id), id, movementId);
            var bytes = await Read(http);
            var photo = await db.ReceiptPhotos.FirstOrDefaultAsync(p => p.MovementId == movementId);
            if (photo is not null) photo.Bytes = bytes;
            else
            {
                if (await db.ReceiptPhotos.CountAsync(p => p.TricountId == id) >= MaxPhotosPerGroup || await db.ReceiptPhotos.CountAsync() >= MaxPhotos)
                    throw new DomainException("No caben más fotos. Quita alguna antigua; el gasto ya está guardado.");
                db.ReceiptPhotos.Add(new ReceiptPhoto { MovementId = movementId, TricountId = id, Bytes = bytes });
            }
            movement.PhotoAt = time.GetUtcNow();
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).ExcludeFromDescription();

        g.MapDelete("/{movementId:guid}/photo", async (Guid id, Guid movementId, AppDbContext db, Access access) =>
        {
            var movement = await Expense(db, await access.Rights(id), id, movementId);
            if (await db.ReceiptPhotos.FirstOrDefaultAsync(p => p.MovementId == movementId) is { } photo) db.ReceiptPhotos.Remove(photo);
            movement.PhotoAt = null;
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).WithName("DeleteExpensePhoto").Produces(204);

        app.MapGet("/api/rates", async (ExchangeRates rates) => await rates.Get()).WithTags("Expenses").WithName("GetRates").RequireAuthorization();
    }

    private static async Task<Movement> Expense(AppDbContext db, Rights rights, Guid id, Guid movementId)
    {
        var movement = await MovementEndpoints.Find(db, id, movementId);
        if (!movement.IsShared) throw new DomainException("Eso no es un gasto repartido.");
        MovementEndpoints.EnsureEditable(rights, movement);
        return movement;
    }

    private static async Task<byte[]> Read(HttpRequest http)
    {
        using var buffer = new MemoryStream();
        var chunk = new byte[16 * 1024];
        int n;
        while ((n = await http.Body.ReadAsync(chunk)) > 0)
        {
            if (buffer.Length + n > MaxPhotoBytes) throw new DomainException("La foto pesa demasiado.");
            buffer.Write(chunk, 0, n);
        }
        var bytes = buffer.ToArray();
        // Solo JPEG, mirando el contenido y no lo que diga la petición: es lo único que se volverá a servir.
        if (bytes.Length < 4 || bytes[0] != 0xFF || bytes[1] != 0xD8 || bytes[2] != 0xFF) throw new DomainException("Eso no es una foto.");
        return bytes;
    }

    private static async Task<MovementDto> Change(Movement movement, ExpenseRequest req, Rights rights, AppDbContext db, ChangeNotifier notify)
    {
        var before = await notify.Describe(movement);
        var parts = movement.Shares.ToDictionary(s => s.PersonId, s => s.AmountCents);
        var peopleBefore = movement.Lines.Select(l => l.PersonId).ToList();
        await Apply(movement, req, rights.Me, db);
        if (db.ChangeTracker.HasChanges())
        {
            await db.SaveChangesAsync();
            await notify.Movement(movement, "cambiado", before, peopleBefore, parts);
        }
        return MovementEndpoints.ToDto(movement, null, true);
    }

    private static async Task Apply(Movement m, ExpenseRequest req, Person me, AppDbContext db)
    {
        if (req.Type is not (MovementType.Expense or MovementType.Income)) throw new DomainException("Aquí solo van gastos e ingresos.");
        var shares = req.Shares ?? [];
        // Quien ya estaba en el gasto puede seguir aunque se le haya borrado del grupo: si no, no se podría corregir.
        var known = await db.People.IgnoreQueryFilters().Where(p => p.TricountId == m.TricountId).Select(p => new { p.Id, p.IsDeleted }).ToListAsync();
        var allowed = known.Where(p => !p.IsDeleted || m.Lines.Any(l => l.PersonId == p.Id)).Select(p => p.Id).ToHashSet();
        if (shares.Select(s => s.PersonId).Append(req.PaidByPersonId).Append(req.RecordedByPersonId ?? me.Id).Any(p => !allowed.Contains(p) && p != m.RecordedByPersonId))
            throw new DomainException("Esa persona no está en este grupo.");
        if (req.Category is not null && !Expenses.Categories.Contains(req.Category)) throw new DomainException("Categoría desconocida.");

        var currency = req.Currency?.Trim().ToUpperInvariant();
        if (currency is null or "" or "EUR")
        {
            MovementEndpoints.EnsureAmount(req.AmountCents);
            (m.Currency, m.OriginalCents, m.Rate, m.TotalCents) = (null, null, null, req.AmountCents);
        }
        else
        {
            if (currency.Length != 3 || currency.Any(c => c is < 'A' or > 'Z')) throw new DomainException("Moneda desconocida.");
            if (req.AmountCents is <= 0 or > Expenses.MaxForeignCents) throw new DomainException("Revisa el importe.");
            if (req.Rate is not (> 0 and < 100_000)) throw new DomainException("Falta a cuántos euros va esa moneda.");
            var rate = Math.Round(req.Rate.Value, 8);
            var euros = Expenses.ToEuros(req.AmountCents, rate);
            MovementEndpoints.EnsureAmount(euros);
            (m.Currency, m.OriginalCents, m.Rate, m.TotalCents) = (currency, req.AmountCents, rate, euros);
        }
        var split = Expenses.Split(m.TotalCents.Value, req.AmountCents, req.SplitMode, [.. shares.Select(s => (s.PersonId, s.Weight))]);
        if (!m.Shares.SequenceEqual(split)) m.Shares = split;
        m.Type = req.Type;
        m.SplitMode = req.SplitMode;
        m.PaidByPersonId = req.PaidByPersonId;
        m.Category = req.Category;
        MovementEndpoints.Common(m, req.Description, req.Date, req.RecordedByPersonId ?? me.Id);

        // Las líneas se editan en su sitio; las de quien ya no participa se quitan (lo que había queda en el registro).
        var net = Expenses.Net(m.Type, req.PaidByPersonId, m.TotalCents.Value, split);
        foreach (var gone in m.Lines.Where(l => !net.ContainsKey(l.PersonId)).ToList())
        {
            m.Lines.Remove(gone);
            db.MovementLines.Remove(gone);
        }
        foreach (var (person, cents) in net)
        {
            var line = m.Lines.FirstOrDefault(l => l.PersonId == person);
            if (line is null) m.Lines.Add(line = new MovementLine { TricountId = m.TricountId, MovementId = m.Id, PersonId = person });
            line.AmountCents = cents;
        }
    }
}
