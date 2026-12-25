using Microsoft.EntityFrameworkCore;
using Poker.Api.Api;
using Poker.Api.Domain;

namespace Poker.Tests.Api;

[Collection("api")]
public class TricountApiTests(ApiFixture api)
{
    private static string NewEmail(string who) => $"{who}-{Guid.NewGuid():N}@test.local";

    [Fact]
    public async Task Un_invitado_juega_y_debe_pero_no_es_del_grupo()
    {
        var ana = api.Client($"ana-{Guid.NewGuid():N}@test.local");
        var t = await ana.Post("/api/tricounts", new CreateTricountRequest("Invitados", "Ana")).Ok<TricountDto>();
        t = await ana.Post($"/api/tricounts/{t.Id}/people", new PersonRequest("Primo", true)).Ok<TricountDto>();
        var guest = t.People.Single(p => p.Name == "Primo");
        Assert.True(guest.IsGuest);
        var mine = await ana.GetAsync("/api/tricounts").Ok<List<TricountSummaryDto>>();
        Assert.Equal(1, mine.Single(x => x.Id == t.Id).PeopleCount);

        // Si vuelve otro día es el mismo, no otro igual.
        t = await ana.Post($"/api/tricounts/{t.Id}/people", new PersonRequest("primo", true)).Ok<TricountDto>();
        Assert.Equal(guest.Id, t.People.Single(p => p.IsGuest).Id);
        // Un invitado no puede ocupar el sitio de alguien del grupo.
        await ana.Post($"/api/tricounts/{t.Id}/people", new PersonRequest("Ana", true)).Problem(400);

        // Al entrar con su cuenta desde el enlace, ya es del grupo.
        var primo = api.Client($"primo-{Guid.NewGuid():N}@test.local");
        t = await primo.Post($"/api/invites/{t.InviteCode}/join", new JoinRequest(guest.Id, null)).Ok<TricountDto>();
        Assert.False(t.People.Single(p => p.Id == guest.Id).IsGuest);
    }

    [Fact]
    public async Task Sin_sesion_no_se_puede_entrar()
    {
        var c = api.Factory.CreateClient();
        await c.GetAsync("/api/tricounts").Problem(401);
    }

    [Fact]
    public async Task Crear_invitar_unirse_y_saldar()
    {
        var ana = api.Client(NewEmail("ana"));
        var t = await ana.Post("/api/tricounts", new CreateTricountRequest("Poker de los jueves", "Ana")).Ok<TricountDto>();
        Assert.Single(t.People);
        Assert.True(t.People[0].IsMe);

        // Ana añade a Berto (sin cuenta) y Carla se une con el enlace eligiendo una persona nueva.
        t = await ana.Post($"/api/tricounts/{t.Id}/people", new PersonRequest("Berto")).Ok<TricountDto>();
        var berto = t.People.Single(p => p.Name == "Berto");
        Assert.False(berto.IsLinked);

        var carla = api.Client(NewEmail("carla"));
        var invite = await carla.GetAsync($"/api/invites/{t.InviteCode}").Ok<InviteDto>();
        Assert.False(invite.AlreadyMember);
        Assert.Equal(2, invite.People.Count);
        t = await carla.Post($"/api/invites/{t.InviteCode}/join", new JoinRequest(null, "Carla")).Ok<TricountDto>();
        var carlaId = t.MyPersonId!.Value;
        var anaId = t.People.Single(p => p.Name == "Ana").Id;

        // Un tercero no ve el tricount.
        var intruso = api.Client(NewEmail("intruso"));
        await intruso.GetAsync($"/api/tricounts/{t.Id}").Problem(403);

        // Deudas: Berto debe 20 € a Ana, Carla debe 10 € a Berto.
        await ana.Post($"/api/tricounts/{t.Id}/movements", new MovementRequest(MovementType.Debt, berto.Id, anaId, 2000, null, null)).Ok<MovementDto>();
        await ana.Post($"/api/tricounts/{t.Id}/movements", new MovementRequest(MovementType.Debt, carlaId, berto.Id, 1000, null, null)).Ok<MovementDto>();
        t = await carla.GetAsync($"/api/tricounts/{t.Id}").Ok<TricountDto>();
        Assert.Equal(2000, t.People.Single(p => p.Id == anaId).BalanceCents);
        Assert.Equal(-1000, t.People.Single(p => p.Id == berto.Id).BalanceCents);
        Assert.Equal(-1000, t.People.Single(p => p.Id == carlaId).BalanceCents);
        Assert.Equal(2, t.SuggestedTransfers.Count);

        // Marcar los reembolsos sugeridos como hechos deja todo a cero.
        foreach (var s in t.SuggestedTransfers)
            await carla.Post($"/api/tricounts/{t.Id}/movements", new MovementRequest(MovementType.Reimbursement, s.FromPersonId, s.ToPersonId, s.AmountCents, null, null)).Ok<MovementDto>();
        t = await ana.GetAsync($"/api/tricounts/{t.Id}").Ok<TricountDto>();
        Assert.All(t.People, p => Assert.Equal(0, p.BalanceCents));
        Assert.Empty(t.SuggestedTransfers);

        var list = await ana.GetAsync("/api/tricounts").Ok<List<TricountSummaryDto>>();
        Assert.Contains(list, x => x.Id == t.Id && x.MyName == "Ana");
    }

    [Fact]
    public async Task Editar_borrar_y_recuperar_queda_en_el_registro()
    {
        var email = NewEmail("dani");
        var dani = api.Client(email);
        var t = await dani.Post("/api/tricounts", new CreateTricountRequest("Registro", "Dani")).Ok<TricountDto>();
        t = await dani.Post($"/api/tricounts/{t.Id}/people", new PersonRequest("Eva")).Ok<TricountDto>();
        var eva = t.People.Single(p => p.Name == "Eva").Id;
        var me = t.MyPersonId!.Value;

        var m = await dani.Post($"/api/tricounts/{t.Id}/movements", new MovementRequest(MovementType.Reimbursement, eva, me, 500, null, null)).Ok<MovementDto>();
        m = await dani.Put($"/api/tricounts/{t.Id}/movements/{m.Id}", new MovementRequest(MovementType.Reimbursement, eva, me, 700, null, null)).Ok<MovementDto>();
        Assert.Equal(700, m.Lines.Single(l => l.PersonId == eva).AmountCents);
        Assert.Equal(-700, m.Lines.Single(l => l.PersonId == me).AmountCents);

        (await dani.DeleteAsync($"/api/tricounts/{t.Id}/movements/{m.Id}")).EnsureSuccessStatusCode();
        var visibles = await dani.GetAsync($"/api/tricounts/{t.Id}/movements").Ok<List<MovementDto>>();
        Assert.Empty(visibles);
        var todos = await dani.GetAsync($"/api/tricounts/{t.Id}/movements?includeDeleted=true").Ok<List<MovementDto>>();
        Assert.True(Assert.Single(todos).IsDeleted);
        await dani.PostAsync($"/api/tricounts/{t.Id}/movements/{m.Id}/restore", null).Ok<MovementDto>();

        // Sigue existiendo en la base de datos y el registro tiene crear, editar, borrar y recuperar.
        var audit = await dani.GetAsync($"/api/tricounts/{t.Id}/audit?take=200").Ok<List<AuditEntryDto>>();
        var movementActions = audit.Where(a => a.EntityId == m.Id).Select(a => a.Action).Reverse().ToList();
        Assert.Equal([AuditAction.Create, AuditAction.Delete, AuditAction.Restore], movementActions);
        var edit = audit.First(a => a.EntityType == "MovementLine" && a.Action == AuditAction.Edit);
        Assert.Contains("500", edit.Before);
        Assert.Contains("700", edit.After);
        Assert.All(audit, a => Assert.Equal("Dani", a.PersonName));
    }

    [Fact]
    public async Task No_se_borra_a_alguien_con_saldo_y_cambiar_quien_eres()
    {
        var fede = api.Client(NewEmail("fede"));
        var t = await fede.Post("/api/tricounts", new CreateTricountRequest("Saldo", "Fede")).Ok<TricountDto>();
        t = await fede.Post($"/api/tricounts/{t.Id}/people", new PersonRequest("Gema")).Ok<TricountDto>();
        var gema = t.People.Single(p => p.Name == "Gema").Id;
        await fede.Post($"/api/tricounts/{t.Id}/movements", new MovementRequest(MovementType.Debt, gema, t.MyPersonId!.Value, 100, null, null)).Ok<MovementDto>();
        var msg = await fede.DeleteAsync($"/api/tricounts/{t.Id}/people/{gema}").Problem(400);
        Assert.Contains("saldo a cero", msg);

        t = await fede.Post($"/api/tricounts/{t.Id}/me", new ChooseMeRequest(gema)).Ok<TricountDto>();
        Assert.Equal(gema, t.MyPersonId);
        Assert.False(t.People.Single(p => p.Name == "Fede").IsLinked);
    }

    [Fact]
    public async Task Regenerar_el_enlace_anula_el_anterior()
    {
        var h = api.Client(NewEmail("hugo"));
        var t = await h.Post("/api/tricounts", new CreateTricountRequest("Enlace", "Hugo")).Ok<TricountDto>();
        var old = t.InviteCode;
        t = await h.PostAsync($"/api/tricounts/{t.Id}/invite", null).Ok<TricountDto>();
        Assert.NotEqual(old, t.InviteCode);
        await api.Client(NewEmail("x")).GetAsync($"/api/invites/{old}").Problem(404);
    }

    [Fact]
    public async Task Nada_se_borra_de_verdad_en_la_base_de_datos()
    {
        var i = api.Client(NewEmail("ines"));
        var t = await i.Post("/api/tricounts", new CreateTricountRequest("Papelera", "Inés")).Ok<TricountDto>();
        (await i.DeleteAsync($"/api/tricounts/{t.Id}")).EnsureSuccessStatusCode();
        Assert.True(await api.Db(db => db.Tricounts.IgnoreQueryFilters().AnyAsync(x => x.Id == t.Id && x.IsDeleted)));
        var deleted = await i.GetAsync("/api/tricounts?deleted=true").Ok<List<TricountSummaryDto>>();
        Assert.Contains(deleted, x => x.Id == t.Id);
        await i.PostAsync($"/api/tricounts/{t.Id}/restore", null).Ok<TricountDto>();
    }
}
