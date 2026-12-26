using Microsoft.EntityFrameworkCore;
using Poker.Api.Data;

namespace Poker.Api.Api;

/// <summary>Tus novedades: lo que otras personas han apuntado, cambiado o borrado de lo tuyo.</summary>
public static class NoticeEndpoints
{
    private const int Shown = 50;

    public static void MapNoticeEndpoints(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/notices").WithTags("Notices").RequireAuthorization();

        g.MapGet("/", async (AppDbContext db, Access access) =>
        {
            var email = access.Email;
            return await db.Notices.Where(n => n.AccountEmail == email).OrderByDescending(n => n.Id).Take(Shown)
                .Select(n => new NoticeDto(n.Id, db.Tricounts.IgnoreQueryFilters().Where(t => t.Id == n.TricountId).Select(t => t.Name).FirstOrDefault() ?? "",
                    n.Title, n.Body, n.Url, n.At, !n.IsRead)).ToListAsync();
        }).WithName("ListNotices");

        // Hasta la última que se ha visto: una que llegue entre medias sigue siendo nueva.
        g.MapPost("/read", async (ReadNoticesRequest req, AppDbContext db, Access access) =>
        {
            var email = access.Email;
            await db.Notices.Where(n => n.AccountEmail == email && n.Id <= req.UpTo && !n.IsRead).ExecuteUpdateAsync(s => s.SetProperty(n => n.IsRead, true));
            return Results.NoContent();
        }).WithName("ReadNotices").Produces(204);
    }
}
