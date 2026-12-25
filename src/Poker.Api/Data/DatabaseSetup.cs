using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;

namespace Poker.Api.Data;

/// <summary>
/// Pone al día la base de datos sin retener el arranque: era casi todo lo que tardaba. La web se enseña ya y solo esperan las
/// peticiones que necesitan datos. Si falla (la base de datos se está despertando...), lo vuelve a intentar la siguiente petición.
/// </summary>
public class DatabaseSetup(IServiceScopeFactory scopes, IConfiguration config, IHostApplicationLifetime app, ILogger<DatabaseSetup> log)
{
    private readonly Lock _lock = new();
    private Task? _ready;

    /// <summary>Se completa cuando ya se puede usar. Todos esperan al mismo intento.</summary>
    public Task Ready
    {
        get
        {
            lock (_lock)
            {
                if (_ready is null or { IsFaulted: true }) _ready = Task.Run(Prepare);
                return _ready;
            }
        }
    }

    private async Task Prepare()
    {
        // Primero la web: con una sola CPU compartida, las dos cosas a la vez retrasan la portada.
        var started = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        using var _ = app.ApplicationStarted.Register(started.SetResult);
        await started.Task;
        try
        {
            using var scope = scopes.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>().Database;
            // Preguntar si falta alguna es bastante más rápido que MigrateAsync, y casi nunca falta.
            if (config.GetValue("Db:Migrate", true) && (await db.GetPendingMigrationsAsync()).Any()) await db.MigrateAsync();
            // Carga ya las claves de las sesiones, para que no las espere la primera persona.
            scope.ServiceProvider.GetRequiredService<IDataProtectionProvider>().CreateProtector("arranque").Protect([1]);
        }
        catch (Exception ex)
        {
            log.LogError(ex, "No se pudo preparar la base de datos");
            throw;
        }
    }
}

public static class DatabaseSetupExtensions
{
    /// <summary>La API espera a la base de datos. Si no llega, 503: la web lo toma como «arrancando» y reintenta sola.</summary>
    public static IApplicationBuilder WaitForDatabase(this WebApplication app)
    {
        var setup = app.Services.GetRequiredService<DatabaseSetup>();
        return app.Use(async (ctx, next) =>
        {
            var path = ctx.Request.Path;
            if (path.StartsWithSegments("/api") && path != "/api/health" && path != "/api/config")
            {
                try { await setup.Ready.WaitAsync(ctx.RequestAborted); }
                catch (Exception) when (!ctx.RequestAborted.IsCancellationRequested)
                {
                    await Results.Problem(title: "El servidor está arrancando. Prueba otra vez en unos segundos.", statusCode: 503).ExecuteAsync(ctx);
                    return;
                }
            }
            await next();
        });
    }
}
