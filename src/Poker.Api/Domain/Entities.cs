namespace Poker.Api.Domain;

/// <summary>Entidad que pertenece a un tricount: el registro de cambios la anota y solo la ven sus miembros.</summary>
public interface ITricountScoped
{
    Guid Id { get; }
    Guid TricountId { get; }
}

/// <summary>Nada se borra de verdad: se marca como borrado y se puede recuperar.</summary>
public interface ISoftDeletable
{
    bool IsDeleted { get; set; }
}

public class Tricount : ITricountScoped, ISoftDeletable
{
    public Guid Id { get; set; } = Guid.NewGuid();
    Guid ITricountScoped.TricountId => Id;
    public required string Name { get; set; }
    public required string CreatedByAccount { get; set; }
    public required string InviteCode { get; set; }
    /// <summary>A quién se deja a cero primero, con un solo pago. Es del grupo: todos ven los mismos pagos sugeridos.</summary>
    public Guid? PriorityPersonId { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public bool IsDeleted { get; set; }
    public List<Person> People { get; set; } = [];
}

public class Person : ITricountScoped, ISoftDeletable
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TricountId { get; set; }
    public required string Name { get; set; }
    /// <summary>Cuenta de Google vinculada; vacía hasta que alguien elige "soy yo".</summary>
    public string? AccountEmail { get; set; }
    /// <summary>Esa cuenta tiene el grupo apartado de su lista. Solo le afecta a ella.</summary>
    public bool IsArchived { get; set; }
    /// <summary>Viene a alguna partida pero no es del grupo: solo se ve en ellas y, mientras no esté en paz, en los saldos. Nunca tiene cuenta.</summary>
    public bool IsGuest { get; set; }
    public bool IsDeleted { get; set; }
}

/// <summary>Debt y Reimbursement, entre dos. Expense: alguien paga algo de varios. Income: alguien cobra algo que es de varios.</summary>
public enum MovementType { Debt, Reimbursement, Game, Expense, Income }

/// <summary>Cómo se reparte un gasto: a partes iguales, por porciones, por importes o por porcentajes.</summary>
public enum SplitMode { Equal, Parts, Amounts, Percent }

/// <summary>Lo que le toca a cada uno en un gasto.</summary>
/// <param name="Weight">Lo que se escribió, en centésimas: 150 son 1,5 porciones, el 1,5 % o 1,50 €, según el reparto.</param>
/// <param name="AmountCents">Lo que sale en euros.</param>
public record ExpenseShare(Guid PersonId, long Weight, long AmountCents);

public class Movement : ITricountScoped, ISoftDeletable
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TricountId { get; set; }
    public MovementType Type { get; set; }
    /// <summary>Concepto opcional ("Cena del sábado", "Préstamo gasolina"...).</summary>
    public string? Description { get; set; }
    public Guid? GameId { get; set; }
    public DateTimeOffset Date { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    /// <summary>Persona que lo registró (se puede registrar a nombre de otra persona).</summary>
    public Guid? RecordedByPersonId { get; set; }
    public bool IsDeleted { get; set; }
    /// <summary>El efecto en los saldos. Es lo único que se suma, también en los gastos.</summary>
    public List<MovementLine> Lines { get; set; } = [];

    // ---------- Solo gastos e ingresos ----------
    /// <summary>Quien lo pagó o, en un ingreso, quien lo cobró.</summary>
    public Guid? PaidByPersonId { get; set; }
    /// <summary>Total en euros.</summary>
    public long? TotalCents { get; set; }
    public SplitMode? SplitMode { get; set; }
    public List<ExpenseShare> Shares { get; set; } = [];
    public string? Category { get; set; }
    /// <summary>Moneda en la que se pagó, si no fue en euros, con lo que costó en ella (en centésimas) y a cuántos euros iba.</summary>
    public string? Currency { get; set; }
    public long? OriginalCents { get; set; }
    public decimal? Rate { get; set; }
    /// <summary>Cuándo se le puso la foto; vacío si no tiene.</summary>
    public DateTimeOffset? PhotoAt { get; set; }

    public bool IsShared => Type is MovementType.Expense or MovementType.Income;
}

/// <summary>Foto del tique. Aparte del movimiento, para no cargarla en cada lista.</summary>
public class ReceiptPhoto
{
    public Guid MovementId { get; set; }
    public Guid TricountId { get; set; }
    public required byte[] Bytes { get; set; }
}

/// <summary>Importe neto de una persona en un movimiento. Las líneas de un movimiento suman 0.
/// Positivo: le deben; negativo: debe.</summary>
public class MovementLine : ITricountScoped
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TricountId { get; set; }
    public Guid MovementId { get; set; }
    public Guid PersonId { get; set; }
    public long AmountCents { get; set; }
}

/// <summary>Table: las fichas y las ciegas que van con ellas, siempre juntas.</summary>
public enum ProfileKind { Table, Prizes }

public class Profile : ITricountScoped, ISoftDeletable
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TricountId { get; set; }
    public ProfileKind Kind { get; set; }
    public required string Name { get; set; }
    public List<ChipColor> Chips { get; set; } = [];
    public List<BlindLevel> Levels { get; set; } = [];
    public PayoutMode PayoutMode { get; set; }
    public List<int> PrizePercents { get; set; } = [];
    public bool IsDeleted { get; set; }
}

public enum GameStatus { Running, Paused, Finished }
public enum PayoutMode { WinnerTakesAll, TopPercent, Cash }

public class ChipColor
{
    public required string Color { get; set; }
    public long Value { get; set; }
    public int CountPerPlayer { get; set; }
}

/// <summary>Un nivel con Big = 0 es un descanso.</summary>
public class BlindLevel
{
    public long Small { get; set; }
    public long Big { get; set; }
    public long Ante { get; set; }
    public int Minutes { get; set; }
    public bool IsBreak => Big == 0;
}

public class PausePeriod
{
    public DateTimeOffset Start { get; set; }
    public DateTimeOffset? End { get; set; }
}

public class Game : ITricountScoped, ISoftDeletable
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TricountId { get; set; }
    public required string Name { get; set; }
    public Guid CreatedByPersonId { get; set; }
    public GameStatus Status { get; set; } = GameStatus.Running;
    public PayoutMode PayoutMode { get; set; }
    public long BuyInCents { get; set; }
    public long RebuyCents { get; set; }
    public List<ChipColor> Chips { get; set; } = [];
    public List<BlindLevel> Levels { get; set; } = [];
    public List<int> PrizePercents { get; set; } = [];
    public DateTimeOffset StartedAt { get; set; } = DateTimeOffset.UtcNow;
    /// <summary>El día que se pone a mano, si no es el que se empezó (una noche que se apunta más tarde). Aparte de StartedAt, que mueve el reloj.</summary>
    public DateTimeOffset? Date { get; set; }
    public List<PausePeriod> Pauses { get; set; } = [];
    public DateTimeOffset? FinishedAt { get; set; }
    /// <summary>En cash: se cerró aceptando un recuento de fichas que no cuadra (se reparte en proporción).</summary>
    public bool AcceptChipMismatch { get; set; }
    /// <summary>Último nivel del que se envió aviso push, para no repetirlo tras un reinicio.</summary>
    public int LastNotifiedLevel { get; set; }
    /// <summary>Sube con cada cambio de la partida o de sus jugadores: detecta cambios a la vez y dice a los móviles si hay novedades.</summary>
    public int Revision { get; set; }
    public bool IsDeleted { get; set; }
    public List<GamePlayer> Players { get; set; } = [];

    public DateTimeOffset PlayedOn => Date ?? StartedAt;
    public long StartingStack => Chips.Sum(c => c.Value * c.CountPerPlayer);
}

public class GamePlayer : ITricountScoped
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TricountId { get; set; }
    public Guid GameId { get; set; }
    public Guid PersonId { get; set; }
    public int Rebuys { get; set; }
    /// <summary>Fichas con las que acaba o se va.</summary>
    public long? FinalChips { get; set; }
    /// <summary>Cuántas fichas de cada color contó, en el orden de los colores de la partida; vacío si puso los puntos a mano.</summary>
    public List<int> FinalChipCounts { get; set; } = [];
    /// <summary>Orden en que quedó eliminado o se fue (1 = el primero). Null si sigue jugando.</summary>
    public int? OutOrder { get; set; }
}

public class Device
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public required string AccountEmail { get; set; }
    public string? PushEndpoint { get; set; }
    public string? PushP256dh { get; set; }
    public string? PushAuth { get; set; }
    public Guid? ActiveTimerGameId { get; set; }
    public DateTimeOffset? LastHeartbeat { get; set; }

    /// <summary>La suscripción ya no existe: se olvida para no reintentar.</summary>
    public void ForgetPush() => PushEndpoint = PushP256dh = PushAuth = null;
}

/// <summary>Lo mismo que se manda como aviso al móvil, guardado para verlo dentro de la app: un aviso puede no llegar, o cerrarse sin leerlo.</summary>
public class Notice
{
    public long Id { get; set; }
    public required string AccountEmail { get; set; }
    public Guid TricountId { get; set; }
    public DateTimeOffset At { get; set; }
    public required string Title { get; set; }
    public required string Body { get; set; }
    /// <summary>Pantalla de la app que abre.</summary>
    public required string Url { get; set; }
    public bool IsRead { get; set; }
}

/// <summary>Una sesión abierta en un móvil. La cookie solo vale mientras exista su fila: así cerrar sesión la anula de verdad, aunque alguien la hubiera copiado.</summary>
public class Session
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public required string AccountEmail { get; set; }
    public DateTimeOffset LastUsedAt { get; set; }
}

public enum AuditAction { Create, Edit, Delete, Restore }

public class AuditEntry
{
    public long Id { get; set; }
    public Guid TricountId { get; set; }
    public DateTimeOffset At { get; set; }
    public required string Account { get; set; }
    public Guid? PersonId { get; set; }
    public required string EntityType { get; set; }
    public Guid EntityId { get; set; }
    public AuditAction Action { get; set; }
    public string? Before { get; set; }
    public string? After { get; set; }
}
