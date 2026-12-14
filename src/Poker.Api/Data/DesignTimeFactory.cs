using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace Poker.Api.Data;

/// <summary>Lo usa "dotnet ef migrations add" para crear el contexto sin arrancar la app.</summary>
public class DesignTimeFactory : IDesignTimeDbContextFactory<AppDbContext>
{
    public AppDbContext CreateDbContext(string[] args) =>
        new(new DbContextOptionsBuilder<AppDbContext>()
            .UseNpgsql("Host=localhost;Database=poker;Username=poker;Password=poker")
            .Options);
}
