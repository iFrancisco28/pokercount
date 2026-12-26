using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.EntityFrameworkCore;
using Poker.Api.Data;

namespace Poker.Api.Api;

/// <summary>Tus datos: llevártelos o borrarlos (derechos de acceso, portabilidad y supresión del RGPD), sin tener que pedírselo a nadie.</summary>
public static class AccountEndpoints
{
    public const string DeletedAccount = "cuenta borrada";
    private static readonly JsonSerializerOptions Readable = new(JsonSerializerDefaults.Web)
    {
        WriteIndented = true, Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping, Converters = { new JsonStringEnumConverter() },
    };

    public static void MapAccountEndpoints(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/me").WithTags("Account").RequireAuthorization();

        g.MapGet("/export", async (AppDbContext db, Access access, TimeProvider time) =>
        {
            var email = access.Email;
            var mine = await db.People.AsNoTracking().Where(p => p.AccountEmail == email).ToListAsync();
            var groups = new List<object>();
            foreach (var me in mine)
            {
                var t = await db.Tricounts.IgnoreQueryFilters().AsNoTracking().FirstAsync(t => t.Id == me.TricountId);
                var names = await db.People.IgnoreQueryFilters().AsNoTracking().Where(p => p.TricountId == t.Id).ToDictionaryAsync(p => p.Id, p => p.Name);
                var movements = await db.Movements.AsNoTracking().Include(m => m.Lines).Where(m => m.TricountId == t.Id).OrderBy(m => m.Date).ToListAsync();
                var games = await db.Games.AsNoTracking().Include(x => x.Players).Where(x => x.TricountId == t.Id).OrderBy(x => x.Date ?? x.StartedAt).ToListAsync();
                groups.Add(new
                {
                    grupo = t.Name,
                    borrado = t.IsDeleted,
                    eres = me.Name,
                    personas = names.Values.Order(),
                    movimientos = movements.Select(m => new
                    {
                        fecha = m.Date, tipo = m.Type, concepto = m.Description, categoria = m.Category,
                        total = m.TotalCents / 100m, pago = m.PaidByPersonId is { } payer ? names.GetValueOrDefault(payer, "?") : null,
                        euros = m.Lines.Where(l => l.AmountCents != 0).ToDictionary(l => names.GetValueOrDefault(l.PersonId, "?"), l => l.AmountCents / 100m),
                    }),
                    partidas = games.Select(x => new
                    {
                        nombre = x.Name, fecha = x.PlayedOn, empezo = x.StartedAt, termino = x.FinishedAt, modo = x.PayoutMode,
                        entradaEuros = x.BuyInCents / 100m, rebuyEuros = x.RebuyCents / 100m, fichas = x.Chips, ciegas = x.Levels,
                        jugadores = x.Players.Select(p => new { nombre = names.GetValueOrDefault(p.PersonId, "?"), p.Rebuys, fichasFinales = p.FinalChips, ordenSalida = p.OutOrder }),
                    }),
                });
            }
            var notices = await db.Notices.Where(n => n.AccountEmail == email).OrderBy(n => n.Id).Select(n => new { fecha = n.At, titulo = n.Title, texto = n.Body }).ToListAsync();
            var json = JsonSerializer.SerializeToUtf8Bytes(new { cuenta = email, fecha = time.GetUtcNow(), grupos = groups, novedades = notices }, Readable);
            return Results.File(json, "application/json", "pokercount-mis-datos.json");
        }).WithName("ExportMyData").Produces(200, contentType: "application/json");

        // Borra la cuenta de verdad. En los grupos compartidos queda tu nombre (si no, las deudas de los demás dejarían de cuadrar),
        // pero nada que lo una a tu correo. Los grupos en los que no hay nadie más con cuenta se borran enteros.
        g.MapDelete("/", async (HttpContext ctx, AppDbContext db, Access access) =>
        {
            var email = access.Email;
            await db.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
            {
                await using var tx = await db.Database.BeginTransactionAsync();
                var mine = db.People.IgnoreQueryFilters().Where(p => p.AccountEmail == email).Select(p => p.TricountId);
                var alone = await mine.Where(id => !db.People.IgnoreQueryFilters().Any(p => p.TricountId == id && p.AccountEmail != null && p.AccountEmail != email)).ToListAsync();

                await db.Devices.Where(d => d.AccountEmail == email).ExecuteDeleteAsync();
                await db.Notices.Where(n => n.AccountEmail == email).ExecuteDeleteAsync();
                await db.Sessions.Where(s => s.AccountEmail == email).ExecuteDeleteAsync(); // en todos sus móviles
                await db.AuditEntries.Where(a => alone.Contains(a.TricountId)).ExecuteDeleteAsync();
                await db.ReceiptPhotos.Where(p => alone.Contains(p.TricountId)).ExecuteDeleteAsync();
                await db.Movements.IgnoreQueryFilters().SelectMany(m => m.Lines).Where(l => alone.Contains(l.TricountId)).ExecuteDeleteAsync();
                await db.Movements.IgnoreQueryFilters().Where(m => alone.Contains(m.TricountId)).ExecuteDeleteAsync();
                await db.GamePlayers.IgnoreQueryFilters().Where(p => alone.Contains(p.TricountId)).ExecuteDeleteAsync();
                await db.Games.IgnoreQueryFilters().Where(x => alone.Contains(x.TricountId)).ExecuteDeleteAsync();
                await db.Profiles.IgnoreQueryFilters().Where(p => alone.Contains(p.TricountId)).ExecuteDeleteAsync();
                await db.People.IgnoreQueryFilters().Where(p => alone.Contains(p.TricountId)).ExecuteDeleteAsync();
                await db.Tricounts.IgnoreQueryFilters().Where(t => alone.Contains(t.Id)).ExecuteDeleteAsync();

                await db.People.IgnoreQueryFilters().Where(p => p.AccountEmail == email).ExecuteUpdateAsync(s => s.SetProperty(p => p.AccountEmail, (string?)null));
                await db.Tricounts.IgnoreQueryFilters().Where(t => t.CreatedByAccount == email).ExecuteUpdateAsync(s => s.SetProperty(t => t.CreatedByAccount, DeletedAccount));
                await db.AuditEntries.Where(a => a.Account == email).ExecuteUpdateAsync(s => s.SetProperty(a => a.Account, DeletedAccount));
                // El correo también aparece dentro de los valores de antes y después.
                var quoted = JsonSerializer.Serialize(email, Readable);
                var replacement = $"\"{DeletedAccount}\"";
                await db.Database.ExecuteSqlAsync($"""
                    UPDATE "AuditEntries" SET "Before" = replace("Before"::text, {quoted}, {replacement})::jsonb, "After" = replace("After"::text, {quoted}, {replacement})::jsonb
                    WHERE strpos("Before"::text, {quoted}) > 0 OR strpos("After"::text, {quoted}) > 0
                    """);
                await tx.CommitAsync();
            });
            await ctx.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            return Results.NoContent();
        }).WithName("DeleteMyAccount");
    }
}
