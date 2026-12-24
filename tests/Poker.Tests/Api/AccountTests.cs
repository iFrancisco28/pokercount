using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Poker.Api.Api;
using Poker.Api.Domain;

namespace Poker.Tests.Api;

/// <summary>Privacidad: llevarte tus datos, borrar la cuenta y que nadie vea el correo de los demás.</summary>
[Collection("api")]
public class AccountTests(ApiFixture api)
{
    private static string NewEmail() => $"cuenta+{Guid.NewGuid():N}@test.local"; // con "+", que en JSON se puede escapar

    private async Task<(HttpClient Ana, HttpClient Beto, string AnaEmail, string BetoEmail, TricountDto T)> Group()
    {
        var (a, b) = (NewEmail(), NewEmail());
        var (ana, beto) = (api.Client(a), api.Client(b));
        var t = await ana.Post("/api/tricounts", new CreateTricountRequest("Compartido", "Ana")).Ok<TricountDto>();
        t = await beto.Post($"/api/invites/{t.InviteCode}/join", new JoinRequest(null, "Beto")).Ok<TricountDto>();
        await ana.Post($"/api/tricounts/{t.Id}/movements", new MovementRequest(MovementType.Debt, t.People.Single(p => p.Name == "Beto").Id,
            t.People.Single(p => p.Name == "Ana").Id, 1500, null, null, "Cena")).Ok<JsonElement>();
        return (ana, beto, a, b, t);
    }

    [Fact]
    public async Task Al_borrar_la_cuenta_no_queda_el_correo_en_ningun_sitio_y_las_deudas_de_los_demas_siguen_cuadrando()
    {
        var (ana, beto, email, _, t) = await Group();
        var solo = await ana.Post("/api/tricounts", new CreateTricountRequest("Solo mío", "Ana")).Ok<TricountDto>();
        await ana.Post("/api/devices", new RegisterDeviceRequest(null, null, null, null)).Ok<DeviceDto>();

        Assert.True((await ana.DeleteAsync("/api/me")).IsSuccessStatusCode);

        Assert.False(await api.Db(db => db.People.IgnoreQueryFilters().AnyAsync(p => p.AccountEmail == email)));
        Assert.False(await api.Db(db => db.Devices.AnyAsync(d => d.AccountEmail == email)));
        Assert.False(await api.Db(db => db.Tricounts.IgnoreQueryFilters().AnyAsync(x => x.CreatedByAccount == email || x.Id == solo.Id)));
        var audit = await api.Db(db => db.AuditEntries.Where(a => a.TricountId == t.Id || a.TricountId == solo.Id).ToListAsync());
        Assert.NotEmpty(audit);
        Assert.DoesNotContain(audit, a => a.TricountId == solo.Id);
        Assert.DoesNotContain(audit, a => (a.Account + a.Before + a.After).Contains(email));

        var after = await beto.GetAsync($"/api/tricounts/{t.Id}").Ok<TricountDto>();
        Assert.Equal(1500, after.People.Single(p => p.Name == "Ana").BalanceCents);
        Assert.False(after.People.Single(p => p.Name == "Ana").IsLinked);
        await ana.GetAsync($"/api/tricounts/{t.Id}").Problem(403);
    }

    [Fact]
    public async Task Te_puedes_llevar_tus_datos_y_no_incluyen_correos_ajenos()
    {
        var (ana, _, email, other, _) = await Group();
        var json = await ana.GetStringAsync("/api/me/export");
        Assert.Contains(email, json);
        Assert.Contains("\"concepto\": \"Cena\"", json);
        Assert.DoesNotContain(other, json);
    }

    [Fact]
    public async Task El_registro_de_cambios_no_ensena_correos()
    {
        var (_, beto, email, other, t) = await Group();
        var json = await beto.GetStringAsync($"/api/tricounts/{t.Id}/audit");
        Assert.Contains("Ana", json);
        Assert.DoesNotContain("@test.local", json);
        Assert.DoesNotContain(t.InviteCode, json);
    }

    [Fact]
    public async Task Se_puede_desvincular_a_quien_eligio_mal_y_deja_de_entrar()
    {
        var (ana, beto, _, _, t) = await Group();
        var betoId = t.People.Single(p => p.Name == "Beto").Id;
        var after = await ana.PostAsync($"/api/tricounts/{t.Id}/people/{betoId}/unlink", null).Ok<TricountDto>();
        Assert.False(after.People.Single(p => p.Id == betoId).IsLinked);
        await beto.GetAsync($"/api/tricounts/{t.Id}").Problem(403);
        await ana.PostAsync($"/api/tricounts/{t.Id}/people/{after.MyPersonId}/unlink", null).Problem(400);
    }
}
