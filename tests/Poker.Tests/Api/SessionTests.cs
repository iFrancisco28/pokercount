using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Headers;
using System.Security.Claims;
using System.Text;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;
using Microsoft.IdentityModel.Tokens;
using Poker.Api.Api;

namespace Poker.Tests.Api;

/// <summary>Login real (sin modo desarrollo): el token de Google se cambia por una sesión propia que dura.</summary>
[Collection("api")]
public class SessionTests(ApiFixture api)
{
    private static readonly SymmetricSecurityKey Key = new(Encoding.UTF8.GetBytes("clave-solo-para-tests-de-32-bytes-o-mas"));

    /// <summary>Un servidor como el de producción, pero que se fía de una clave de test en vez de las de Google.</summary>
    private WebApplicationFactory<Program> NewServer(string environment = "Testing") => new WebApplicationFactory<Program>().WithWebHostBuilder(b =>
    {
        b.UseEnvironment(environment);
        b.UseSetting("ConnectionStrings:Db", api.ConnectionString);
        b.UseSetting("Auth:DevMode", "false");
        b.UseSetting("Auth:GoogleClientId", "cliente-test");
        b.UseSetting("Timer:Enabled", "false");
        b.ConfigureServices(s => s.PostConfigure<JwtBearerOptions>(JwtBearerDefaults.AuthenticationScheme, o =>
        {
            o.Configuration = new OpenIdConnectConfiguration();
            o.TokenValidationParameters.IssuerSigningKey = Key;
        }));
    });

    private static string GoogleToken(string email, bool verified = true, string audience = "cliente-test", int minutes = 60) =>
        new JwtSecurityTokenHandler().WriteToken(new JwtSecurityToken("https://accounts.google.com", audience,
            [new Claim("email", email), new Claim("email_verified", verified ? "true" : "false", ClaimValueTypes.Boolean), new Claim("given_name", "Ana")],
            DateTime.UtcNow.AddHours(-3), DateTime.UtcNow.AddMinutes(minutes), new SigningCredentials(Key, SecurityAlgorithms.HmacSha256)));

    private static Task<HttpResponseMessage> Login(HttpClient c, string token)
    {
        var req = new HttpRequestMessage(HttpMethod.Post, "/api/auth/google");
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return c.SendAsync(req);
    }

    [Fact]
    public async Task La_sesion_sigue_valiendo_sin_el_token_de_Google_y_tras_reiniciar_el_servidor()
    {
        var email = $"Ana-{Guid.NewGuid():N}@Gmail.com";
        string cookie;
        await using (var server = NewServer())
        {
            var c = server.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = false });
            await c.GetAsync("/api/tricounts").Problem(401);
            var response = await Login(c, GoogleToken(email));
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            var setCookie = Assert.Single(response.Headers.GetValues("Set-Cookie"));
            Assert.Contains("httponly", setCookie);
            Assert.Contains("samesite=lax", setCookie);
            Assert.Contains("expires=", setCookie); // sobrevive a cerrar el navegador
            cookie = setCookie.Split(';')[0];
            c.DefaultRequestHeaders.Add("Cookie", cookie);
            var t = await c.Post("/api/tricounts", new CreateTricountRequest("Sesión", "Ana")).Ok<TricountDto>();
            Assert.Single(t.People);
        }

        await using var restarted = NewServer();
        var again = restarted.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = false });
        again.DefaultRequestHeaders.Add("Cookie", cookie);
        var list = await again.GetAsync("/api/tricounts").Ok<List<TricountSummaryDto>>();
        Assert.Equal("Sesión", Assert.Single(list).Name);
    }

    [Fact]
    public async Task No_se_entra_con_un_token_que_no_vale()
    {
        await using var server = NewServer();
        var c = server.CreateClient();
        await c.PostAsync("/api/auth/google", null).Problem(401);
        await Login(c, GoogleToken("a@gmail.com", minutes: -60)).Problem(401);              // caducado
        await Login(c, GoogleToken("a@gmail.com", audience: "otra-app")).Problem(401);      // emitido para otra web
        await Login(c, GoogleToken("a@gmail.com", verified: false)).Problem(403);           // correo sin verificar
        await c.GetAsync("/api/tricounts").Problem(401);
    }

    [Fact]
    public async Task Cerrar_sesion_la_quita_y_la_cabecera_de_desarrollo_no_sirve()
    {
        await using var server = NewServer();
        var c = server.CreateClient();
        (await Login(c, GoogleToken($"b-{Guid.NewGuid():N}@gmail.com"))).EnsureSuccessStatusCode();
        await c.GetAsync("/api/tricounts").Ok<List<TricountSummaryDto>>();
        (await c.PostAsync("/api/auth/logout", null)).EnsureSuccessStatusCode();
        c.DefaultRequestHeaders.Add("X-Dev-User", "b@gmail.com");
        await c.GetAsync("/api/tricounts").Problem(401);
    }

    /// <summary>Entra y devuelve un cliente que manda siempre esa cookie, como haría quien la hubiera copiado.</summary>
    private static async Task<HttpClient> Phone(WebApplicationFactory<Program> server, string email)
    {
        var c = server.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = false });
        var response = await Login(c, GoogleToken(email));
        c.DefaultRequestHeaders.Add("Cookie", response.Headers.GetValues("Set-Cookie").Single().Split(';')[0]);
        await c.GetAsync("/api/tricounts").Ok<List<TricountSummaryDto>>();
        return c;
    }

    [Fact]
    public async Task Una_cookie_copiada_deja_de_valer_al_cerrar_sesion_y_los_otros_moviles_siguen()
    {
        await using var server = NewServer();
        var email = $"c-{Guid.NewGuid():N}@gmail.com";
        var (one, two, stranger) = (await Phone(server, email), await Phone(server, email), await Phone(server, $"d-{Guid.NewGuid():N}@gmail.com"));

        (await one.PostAsync("/api/auth/logout", null)).EnsureSuccessStatusCode();
        await one.GetAsync("/api/tricounts").Problem(401);
        await two.GetAsync("/api/tricounts").Ok<List<TricountSummaryDto>>();

        var three = await Phone(server, email);
        (await three.PostAsync("/api/auth/logout?everywhere=true", null)).EnsureSuccessStatusCode();
        await two.GetAsync("/api/tricounts").Problem(401);
        await three.GetAsync("/api/tricounts").Problem(401);
        await stranger.GetAsync("/api/tricounts").Ok<List<TricountSummaryDto>>();
    }

    [Fact]
    public async Task Borrar_la_cuenta_cierra_todas_sus_sesiones()
    {
        await using var server = NewServer();
        var email = $"e-{Guid.NewGuid():N}@gmail.com";
        var (one, two) = (await Phone(server, email), await Phone(server, email));
        (await one.DeleteAsync("/api/me")).EnsureSuccessStatusCode();
        await two.GetAsync("/api/tricounts").Problem(401);
    }

    [Fact]
    public async Task En_produccion_se_entra_con_la_cookie_protegida_y_se_sale()
    {
        await using var server = NewServer("Production");
        // Como un navegador de verdad: por HTTPS y guardando él las cookies.
        var c = server.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost") });
        var response = await Login(c, GoogleToken($"p-{Guid.NewGuid():N}@gmail.com"));
        var cookie = Assert.Single(response.Headers.GetValues("Set-Cookie"));
        // Si falta algo de esto, el navegador descarta una cookie "__Host-" y no se podría entrar.
        Assert.StartsWith("__Host-", cookie);
        Assert.Contains("; secure", cookie);
        Assert.Contains("; path=/;", cookie);
        Assert.DoesNotContain("domain=", cookie);
        await c.Post("/api/tricounts", new CreateTricountRequest("Producción", "Ana")).Ok<TricountDto>();
        Assert.Single(await c.GetAsync("/api/tricounts").Ok<List<TricountSummaryDto>>());
        (await c.PostAsync("/api/auth/logout", null)).EnsureSuccessStatusCode();
        await c.GetAsync("/api/tricounts").Problem(401);
    }

    [Theory]
    [InlineData("cross-site", 403)]
    [InlineData("same-site", 403)]
    [InlineData("same-origin", 200)]
    public async Task Otra_web_no_puede_hacer_cambios(string site, int expected)
    {
        await using var server = NewServer();
        var c = await Phone(server, $"f-{Guid.NewGuid():N}@gmail.com");
        c.DefaultRequestHeaders.Add("Sec-Fetch-Site", site);
        var response = await c.Post("/api/tricounts", new CreateTricountRequest("X", "Ana"));
        Assert.Equal(expected, response.IsSuccessStatusCode ? 200 : (int)response.StatusCode);
    }
}
