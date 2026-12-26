using System.Linq.Expressions;
using System.Text.Json;
using Microsoft.AspNetCore.DataProtection.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Poker.Api.Domain;

namespace Poker.Api.Data;

public class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options), IDataProtectionKeyContext
{
    /// <summary>Claves que cifran las cookies de sesión.</summary>
    public DbSet<DataProtectionKey> DataProtectionKeys => Set<DataProtectionKey>();
    public DbSet<Session> Sessions => Set<Session>();
    public DbSet<Tricount> Tricounts => Set<Tricount>();
    public DbSet<Person> People => Set<Person>();
    public DbSet<Movement> Movements => Set<Movement>();
    public DbSet<MovementLine> MovementLines => Set<MovementLine>();
    public DbSet<ReceiptPhoto> ReceiptPhotos => Set<ReceiptPhoto>();
    public DbSet<Profile> Profiles => Set<Profile>();
    public DbSet<Game> Games => Set<Game>();
    public DbSet<GamePlayer> GamePlayers => Set<GamePlayer>();
    public DbSet<Device> Devices => Set<Device>();
    public DbSet<Notice> Notices => Set<Notice>();
    public DbSet<AuditEntry> AuditEntries => Set<AuditEntry>();

    internal static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new System.Text.Json.Serialization.JsonStringEnumConverter() } };

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<Session>(e =>
        {
            e.Property(x => x.AccountEmail).HasMaxLength(320);
            e.HasIndex(x => x.AccountEmail);
        });

        b.Entity<Tricount>(e =>
        {
            e.Property(x => x.Name).HasMaxLength(100);
            e.Property(x => x.InviteCode).HasMaxLength(40);
            e.HasIndex(x => x.InviteCode).IsUnique();
            e.HasMany(x => x.People).WithOne().HasForeignKey(x => x.TricountId);
        });

        b.Entity<Person>(e =>
        {
            e.Property(x => x.Name).HasMaxLength(60);
            e.Property(x => x.AccountEmail).HasMaxLength(320);
            // Una cuenta es como mucho una persona (sin contar borradas) en cada tricount.
            e.HasIndex(x => new { x.TricountId, x.AccountEmail }).IsUnique().HasFilter("\"AccountEmail\" IS NOT NULL AND NOT \"IsDeleted\"");
            e.HasIndex(x => x.AccountEmail);
        });

        b.Entity<Movement>(e =>
        {
            e.HasIndex(x => x.TricountId);
            e.HasIndex(x => x.GameId).IsUnique(); // una partida, un movimiento
            e.Property(x => x.Type).HasConversion<string>().HasMaxLength(20);
            e.Property(x => x.Description).HasMaxLength(80);
            e.HasMany(x => x.Lines).WithOne().HasForeignKey(x => x.MovementId);
            e.Property(x => x.SplitMode).HasConversion<string>().HasMaxLength(20);
            JsonColumn(e.Property(x => x.Shares));
            e.Property(x => x.Category).HasMaxLength(20);
            e.Property(x => x.Currency).HasMaxLength(3);
            e.Property(x => x.Rate).HasPrecision(18, 8);
            e.Ignore(x => x.IsShared);
        });

        b.Entity<ReceiptPhoto>(e =>
        {
            e.HasKey(x => x.MovementId);
            e.HasIndex(x => x.TricountId);
        });

        b.Entity<MovementLine>(e => e.HasIndex(x => x.PersonId));

        b.Entity<Profile>(e =>
        {
            e.Property(x => x.Name).HasMaxLength(60);
            e.Property(x => x.Kind).HasConversion<string>().HasMaxLength(20);
            e.Property(x => x.PayoutMode).HasConversion<string>().HasMaxLength(20);
            JsonColumn(e.Property(x => x.Chips));
            JsonColumn(e.Property(x => x.Levels));
            JsonColumn(e.Property(x => x.PrizePercents));
        });

        b.Entity<Game>(e =>
        {
            e.Property(x => x.Name).HasMaxLength(80);
            e.HasIndex(x => x.TricountId);
            e.Property(x => x.Status).HasConversion<string>().HasMaxLength(20);
            e.Property(x => x.PayoutMode).HasConversion<string>().HasMaxLength(20);
            JsonColumn(e.Property(x => x.Chips));
            JsonColumn(e.Property(x => x.Levels));
            JsonColumn(e.Property(x => x.PrizePercents));
            JsonColumn(e.Property(x => x.Pauses));
            e.Property(x => x.Revision).IsConcurrencyToken();
            e.HasMany(x => x.Players).WithOne().HasForeignKey(x => x.GameId);
            e.Ignore(x => x.StartingStack);
        });

        b.Entity<GamePlayer>(e =>
        {
            e.HasIndex(x => new { x.GameId, x.PersonId }).IsUnique();
            JsonColumn(e.Property(x => x.FinalChipCounts));
        });

        b.Entity<Device>(e =>
        {
            e.Property(x => x.AccountEmail).HasMaxLength(320);
            e.HasIndex(x => x.ActiveTimerGameId);
        });

        b.Entity<Notice>(e =>
        {
            e.Property(x => x.AccountEmail).HasMaxLength(320);
            e.HasIndex(x => new { x.AccountEmail, x.Id });
        });

        b.Entity<AuditEntry>(e =>
        {
            e.HasIndex(x => new { x.TricountId, x.At });
            e.Property(x => x.EntityType).HasMaxLength(40);
            e.Property(x => x.Action).HasConversion<string>().HasMaxLength(20);
            e.Property(x => x.Before).HasColumnType("jsonb");
            e.Property(x => x.After).HasColumnType("jsonb");
        });

        // Los ids los pone la app, no la base de datos. Sin decirlo, EF toma por ya existente lo que se añade a algo que ya estaba guardado
        // (un jugador que llega con la partida empezada) e intenta modificarlo en vez de crearlo.
        foreach (var key in b.Model.GetEntityTypes().Select(t => t.FindPrimaryKey()?.Properties[0]).Where(p => p?.ClrType == typeof(Guid)))
            key!.ValueGenerated = Microsoft.EntityFrameworkCore.Metadata.ValueGenerated.Never;

        // Lo borrado no aparece en las consultas normales; se ve con IgnoreQueryFilters().
        foreach (var type in b.Model.GetEntityTypes().Where(t => typeof(ISoftDeletable).IsAssignableFrom(t.ClrType)))
        {
            var param = Expression.Parameter(type.ClrType, "x");
            var body = Expression.Not(Expression.Property(param, nameof(ISoftDeletable.IsDeleted)));
            b.Entity(type.ClrType).HasQueryFilter(Expression.Lambda(body, param));
        }
    }

    /// <summary>Guarda una lista como jsonb. El comparador hace que EF detecte cambios dentro de la lista.</summary>
    private static void JsonColumn<T>(Microsoft.EntityFrameworkCore.Metadata.Builders.PropertyBuilder<List<T>> property)
    {
        property.HasColumnType("jsonb").HasConversion(
            v => JsonSerializer.Serialize(v, Json),
            v => JsonSerializer.Deserialize<List<T>>(v, Json) ?? new List<T>(),
            new ValueComparer<List<T>>(
                (a, c) => JsonSerializer.Serialize(a, Json) == JsonSerializer.Serialize(c, Json),
                v => JsonSerializer.Serialize(v, Json).GetHashCode(),
                v => JsonSerializer.Deserialize<List<T>>(JsonSerializer.Serialize(v, Json), Json)!));
    }
}
