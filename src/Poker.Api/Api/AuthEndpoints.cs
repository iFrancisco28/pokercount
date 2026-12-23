using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Poker.Api.Auth;

namespace Poker.Api.Api;

public static class AuthEndpoints
{
    public static void MapAuthEndpoints(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/auth").WithTags("Auth");

        // Cambia un token de Google recién emitido (cabecera Authorization) por la sesión propia de la app.
        g.MapPost("/google", async (HttpContext ctx) =>
        {
            var email = ctx.User.FindFirstValue("email")!.Trim().ToLowerInvariant();
            var name = ctx.User.FindFirstValue("given_name") ?? ctx.User.FindFirstValue("name") ?? email.Split('@')[0];
            var identity = new ClaimsIdentity([new Claim("email", email), new Claim("name", name)], CookieAuthenticationDefaults.AuthenticationScheme);
            await ctx.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, new ClaimsPrincipal(identity),
                new AuthenticationProperties { IsPersistent = true });
            return new SessionDto(email, name);
        }).WithName("LoginWithGoogle").RequireAuthorization(AuthSetup.GooglePolicy);

        g.MapPost("/logout", async (HttpContext ctx) =>
        {
            await ctx.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            return Results.NoContent();
        }).WithName("Logout").AllowAnonymous();
    }
}
