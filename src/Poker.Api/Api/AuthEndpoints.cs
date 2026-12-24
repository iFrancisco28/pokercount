using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.EntityFrameworkCore;
using Poker.Api.Auth;
using Poker.Api.Data;
using Poker.Api.Domain;

namespace Poker.Api.Api;

public static class AuthEndpoints
{
    public static void MapAuthEndpoints(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/auth").WithTags("Auth");

        // Cambia un token de Google recién emitido (cabecera Authorization) por la sesión propia de la app.
        g.MapPost("/google", async (HttpContext ctx, AppDbContext db, TimeProvider time) =>
        {
            var email = ctx.User.FindFirstValue("email")!.Trim().ToLowerInvariant();
            var name = ctx.User.FindFirstValue("given_name") ?? ctx.User.FindFirstValue("name") ?? email.Split('@')[0];
            var now = time.GetUtcNow();
            await db.Sessions.Where(s => s.LastUsedAt < now - AuthSetup.SessionLength).ExecuteDeleteAsync(); // las caducadas, de paso
            var session = new Session { AccountEmail = email, LastUsedAt = now };
            db.Sessions.Add(session);
            await db.SaveChangesAsync();
            var identity = new ClaimsIdentity([new Claim("email", email), new Claim("name", name), new Claim(AuthSetup.SessionIdClaim, session.Id.ToString())], CookieAuthenticationDefaults.AuthenticationScheme);
            await ctx.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, new ClaimsPrincipal(identity),
                new AuthenticationProperties { IsPersistent = true });
            return new SessionDto(email, name);
        }).WithName("LoginWithGoogle").RequireAuthorization(AuthSetup.GooglePolicy);

        // Cierra la sesión de este móvil o las de todos, y con ella los avisos: un móvil sin sesión no debe seguir recibiéndolos.
        g.MapPost("/logout", async (HttpContext ctx, AppDbContext db, ICurrentUser user, Guid? deviceId, bool? everywhere) =>
        {
            if (user.Email is { } email)
            {
                var all = everywhere ?? false;
                var sid = Guid.TryParse(ctx.User.FindFirstValue(AuthSetup.SessionIdClaim), out var id) ? id : Guid.Empty;
                await db.Sessions.Where(s => s.AccountEmail == email && (all || s.Id == sid)).ExecuteDeleteAsync();
                await db.Devices.Where(d => d.AccountEmail == email && (all || d.Id == deviceId)).ExecuteDeleteAsync();
            }
            await ctx.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            return Results.NoContent();
        }).WithName("Logout").AllowAnonymous();
    }
}
