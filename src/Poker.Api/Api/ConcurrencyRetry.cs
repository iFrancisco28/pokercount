using Microsoft.EntityFrameworkCore;
using Npgsql;
using Poker.Api.Data;

namespace Poker.Api.Api;

/// <summary>Lo que el usuario estaba editando ha cambiado mientras tanto: no se pisa, se le avisa.</summary>
public class ConflictException(string message) : Exception(message);

/// <summary>
/// Si dos móviles cambian lo mismo a la vez, la base de datos rechaza al segundo. Aquí se repite su petición desde cero, ya con
/// los datos nuevos: dos "+1 rebuy" a la vez acaban siendo +2, y el segundo "cerrar partida" ve que ya está cerrada.
/// </summary>
public class ConcurrencyRetryFilter : IEndpointFilter
{
    private const int MaxAttempts = 8;

    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                return await next(context);
            }
            catch (DbUpdateException ex) when (attempt < MaxAttempts && IsConflict(ex))
            {
                context.HttpContext.RequestServices.GetRequiredService<AppDbContext>().ChangeTracker.Clear();
                await Task.Delay(Random.Shared.Next(5, 25 * attempt), context.HttpContext.RequestAborted);
            }
        }
    }

    public static bool IsConflict(Exception? ex) =>
        ex is DbUpdateConcurrencyException or DbUpdateException { InnerException: PostgresException { SqlState: PostgresErrorCodes.UniqueViolation } };
}
