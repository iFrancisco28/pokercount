using Poker.Api.Domain;
using Poker.Api.Timer;

namespace Poker.Api.Api;

// ---------- Tricount ----------
public record TricountSummaryDto(Guid Id, string Name, Guid? MyPersonId, string? MyName, long MyBalanceCents, int PeopleCount, bool IsDeleted, bool CanManage);
public record CreateTricountRequest(string Name, string MyName);
public record RenameRequest(string Name);
public record PersonDto(Guid Id, string Name, bool IsLinked, bool IsMe, long BalanceCents, bool IsDeleted, bool IsGuest, bool CanEdit);
public record TransferDto(Guid FromPersonId, Guid ToPersonId, long AmountCents);
public record TricountDto(Guid Id, string Name, string InviteCode, Guid? MyPersonId, List<PersonDto> People, List<TransferDto> SuggestedTransfers,
    Guid? PriorityPersonId, bool CanManage);
/// <param name="PersonId">Null para que no la tenga nadie.</param>
public record PriorityRequest(Guid? PersonId);
/// <param name="IsGuest">Null al editar para no cambiarlo.</param>
public record PersonRequest(string Name, bool? IsGuest = null);
public record ChooseMeRequest(Guid PersonId);

// ---------- Invitaciones ----------
public record InvitePersonDto(Guid Id, string Name, bool IsLinked, bool IsMe, bool IsGuest);
public record InviteDto(Guid TricountId, string TricountName, bool AlreadyMember, List<InvitePersonDto> People);
public record JoinRequest(Guid? PersonId, string? NewName);

// ---------- Movimientos ----------
public record MovementLineDto(Guid PersonId, long AmountCents);
public record MovementDto(Guid Id, MovementType Type, string? Description, Guid? GameId, string? GameName, DateTimeOffset Date, DateTimeOffset CreatedAt,
    Guid? RecordedByPersonId, bool IsDeleted, List<MovementLineDto> Lines, bool CanEdit);
/// <summary>Deuda: From debe a To. Reembolso: From paga a To.</summary>
/// <param name="Id">Lo elige el móvil al crear: si repite el envío porque no le llegó la respuesta, no se apunta dos veces.</param>
public record MovementRequest(MovementType Type, Guid FromPersonId, Guid ToPersonId, long AmountCents, DateTimeOffset? Date, Guid? RecordedByPersonId, string? Description = null, Guid? Id = null);

// ---------- Registro ----------
/// <param name="Subject">De qué o de quién va el cambio: el nombre de la partida, del jugador, de la persona...</param>
public record AuditEntryDto(long Id, DateTimeOffset At, Guid? PersonId, string? PersonName, string EntityType, Guid EntityId, string? Subject,
    AuditAction Action, string? Before, string? After);

// ---------- Perfiles ----------
public record ProfileDto(Guid Id, ProfileKind Kind, string Name, List<ChipColor> Chips, List<BlindLevel> Levels, PayoutMode PayoutMode, List<int> PrizePercents, bool CanEdit);
public record ProfileRequest(ProfileKind Kind, string Name, List<ChipColor>? Chips, List<BlindLevel>? Levels, PayoutMode? PayoutMode, List<int>? PrizePercents);
public record GenerateBlindsRequest(long StartBig, double Factor, int Minutes, int Count, bool WithAnte, int BreakEvery, int BreakMinutes);

// ---------- Partidas ----------
/// <param name="Won">Partidas de las que salió ganando dinero.</param>
/// <param name="BestCents">Su mejor partida.</param>
public record RankingDto(Guid PersonId, string Name, bool IsGuest, int Games, int Won, long NetCents, long BestCents);
public record GameSummaryDto(Guid Id, string Name, GameStatus Status, PayoutMode PayoutMode, DateTimeOffset Date, DateTimeOffset? FinishedAt,
    int PlayerCount, long PotCents, bool IsDeleted, bool CanEdit);
/// <param name="Id">Como en los movimientos: repetir el envío no crea otra partida.</param>
public record CreateGameRequest(string Name, List<Guid> PlayerPersonIds, PayoutMode PayoutMode, long BuyInCents, long RebuyCents,
    List<ChipColor> Chips, List<BlindLevel> Levels, List<int>? PrizePercents, DateTimeOffset? Date = null, Guid? Id = null);
/// <param name="Date">El día de la partida. Null para no cambiarlo.</param>
/// <param name="Revision">La que tenía la partida al abrir los ajustes: si ha cambiado, no se pisa.</param>
public record GameSettingsRequest(string Name, PayoutMode PayoutMode, long BuyInCents, long RebuyCents,
    List<ChipColor> Chips, List<BlindLevel> Levels, List<int>? PrizePercents, int? Revision = null, DateTimeOffset? Date = null);
public record RevisionDto(int Revision);
public record GamePlayerDto(Guid PersonId, string Name, int Rebuys, long? FinalChips, List<int> FinalChipCounts, int? OutOrder, int? Position, long PaidInCents,
    long? PayoutCents, long? NetCents);
public record ClockDto(int LevelIndex, double ElapsedSeconds, double? RemainingSeconds, bool IsPaused, DateTimeOffset? NextChangeAt,
    List<DateTimeOffset> UpcomingChanges, DateTimeOffset ServerNow, string Version);
public record GameDto(Guid Id, Guid TricountId, string Name, GameStatus Status, PayoutMode PayoutMode, long BuyInCents, long RebuyCents,
    List<ChipColor> Chips, List<BlindLevel> Levels, List<int> PrizePercents, long StartingStack, long PotCents, long ExpectedChips,
    double ChipValueCents, long RebuyChips, bool AcceptChipMismatch,
    DateTimeOffset StartedAt, DateTimeOffset Date, DateTimeOffset? FinishedAt, Guid? MovementId, List<GamePlayerDto> Players, ClockDto Clock,
    int ActiveTimerDevices, bool IsDeleted, int Revision, bool CanEdit);
public record AddPlayerRequest(Guid PersonId);
public record EditPlayerRequest(int Rebuys, long? FinalChips, int? OutOrder, List<int>? ChipCounts = null);
public record RebuyRequest(int Delta);
public record OutRequest(long? FinalChips, List<int>? ChipCounts = null);
public record FinishRequest(List<FinalChipsDto>? FinalChips, bool? AcceptChipMismatch);
public record FinalChipsDto(Guid PersonId, long Chips, List<int>? ChipCounts = null);
public record ShiftLevelRequest(int Delta);
/// <summary>Resultado de una acción sobre una partida: su estado y, si hace falta, un aviso.</summary>
public record GameActionResult(GameDto Game, string? Warning);

// ---------- Dispositivos y temporizador ----------
public record PushKeyDto(string? PublicKey);
public record RegisterDeviceRequest(Guid? DeviceId, string? PushEndpoint, string? P256dh, string? Auth);
public record DeviceDto(Guid Id, bool HasPush, Guid? ActiveTimerGameId);
public record TimerRequest(Guid DeviceId);
/// <param name="DelaySeconds">Para que dé tiempo a bloquear el móvil antes de que llegue.</param>
public record TestPushRequest(Guid DeviceId, int DelaySeconds = 0);
public record TestPushResult(PushResult Result);
public record HeartbeatResult(bool StillActive, ClockDto? Clock);
public record ClientConfigDto(string? GoogleClientId, bool DevMode);
public record SessionDto(string Email, string Name);

/// <param name="Url">Pantalla de la app donde se ve.</param>
public record NoticeDto(long Id, string Group, string Title, string Body, string Url, DateTimeOffset At, bool IsNew);
public record ReadNoticesRequest(long UpTo);
