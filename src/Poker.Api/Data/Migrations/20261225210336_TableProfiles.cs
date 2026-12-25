using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Poker.Api.Data.Migrations
{
    /// <summary>
    /// Une los perfiles de fichas y de ciegas en uno de mesa, sin perder ninguno: cada perfil de fichas se queda con las ciegas
    /// principales del grupo, y cada perfil de ciegas propio, con sus fichas principales. Añade el de fichas pequeñas a los grupos que ya había.
    /// </summary>
    public partial class TableProfiles : Migration
    {
        private const string Chips = """[{"color":"blanca","value":25,"countPerPlayer":12},{"color":"roja","value":50,"countPerPlayer":14},{"color":"verde","value":100,"countPerPlayer":10},{"color":"azul","value":500,"countPerPlayer":4},{"color":"negra","value":1000,"countPerPlayer":1}]""";
        private const string Levels = """[{"small":25,"big":50,"ante":0,"minutes":20,"isBreak":false},{"small":50,"big":100,"ante":0,"minutes":20,"isBreak":false},{"small":75,"big":150,"ante":0,"minutes":20,"isBreak":false},{"small":100,"big":200,"ante":0,"minutes":20,"isBreak":false},{"small":150,"big":300,"ante":0,"minutes":20,"isBreak":false},{"small":200,"big":400,"ante":0,"minutes":20,"isBreak":false},{"small":300,"big":600,"ante":0,"minutes":20,"isBreak":false},{"small":400,"big":800,"ante":0,"minutes":20,"isBreak":false},{"small":600,"big":1200,"ante":0,"minutes":20,"isBreak":false},{"small":800,"big":1600,"ante":0,"minutes":20,"isBreak":false}]""";
        private const string SmallChips = """[{"color":"blanca","value":5,"countPerPlayer":12},{"color":"roja","value":10,"countPerPlayer":14},{"color":"verde","value":20,"countPerPlayer":10},{"color":"azul","value":50,"countPerPlayer":6},{"color":"negra","value":100,"countPerPlayer":3}]""";
        private const string SmallLevels = """[{"small":5,"big":10,"ante":0,"minutes":20,"isBreak":false},{"small":10,"big":20,"ante":0,"minutes":20,"isBreak":false},{"small":15,"big":30,"ante":0,"minutes":20,"isBreak":false},{"small":20,"big":40,"ante":0,"minutes":20,"isBreak":false},{"small":30,"big":60,"ante":0,"minutes":20,"isBreak":false},{"small":40,"big":80,"ante":0,"minutes":20,"isBreak":false},{"small":60,"big":120,"ante":0,"minutes":20,"isBreak":false},{"small":80,"big":160,"ante":0,"minutes":20,"isBreak":false},{"small":120,"big":240,"ante":0,"minutes":20,"isBreak":false},{"small":160,"big":320,"ante":0,"minutes":20,"isBreak":false}]""";

        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Las ciegas principales (las estándar o, si no están, las primeras) ya van dentro de los perfiles de fichas: su perfil suelto
            // sobra. Solo si hay algún perfil de fichas donde meterlas; si no, se conservan como las demás.
            migrationBuilder.Sql($$"""
                WITH main AS (
                    SELECT DISTINCT ON (b."TricountId") b."Id", b."TricountId", b."Levels"
                    FROM "Profiles" b
                    WHERE b."Kind" = 'Blinds' AND NOT b."IsDeleted"
                    ORDER BY b."TricountId", (b."Name" LIKE 'Estándar%') DESC, b."Name", b."Id"
                ), chips AS (
                    SELECT DISTINCT ON (c."TricountId") c."TricountId", c."Chips"
                    FROM "Profiles" c
                    WHERE c."Kind" = 'Chips' AND NOT c."IsDeleted"
                    ORDER BY c."TricountId", (c."Name" LIKE 'Estándar%') DESC, c."Name", c."Id"
                )
                UPDATE "Profiles" p SET
                    "Levels" = CASE WHEN p."Kind" = 'Chips'
                        THEN COALESCE((SELECT m."Levels" FROM main m WHERE m."TricountId" = p."TricountId"), '{{Levels}}'::jsonb) ELSE p."Levels" END,
                    "Chips" = CASE WHEN p."Kind" = 'Blinds'
                        THEN COALESCE((SELECT c."Chips" FROM chips c WHERE c."TricountId" = p."TricountId"), '{{Chips}}'::jsonb) ELSE p."Chips" END,
                    "IsDeleted" = p."IsDeleted" OR (p."Id" IN (SELECT m."Id" FROM main m) AND p."TricountId" IN (SELECT c."TricountId" FROM chips c)),
                    "Kind" = 'Table'
                WHERE p."Kind" IN ('Chips', 'Blinds');
                """);
            migrationBuilder.Sql($$"""
                INSERT INTO "Profiles" ("Id", "TricountId", "Kind", "Name", "Chips", "Levels", "PayoutMode", "PrizePercents", "IsDeleted")
                SELECT gen_random_uuid(), t."Id", 'Table', 'Fichas pequeñas (1.000)', '{{SmallChips}}'::jsonb, '{{SmallLevels}}'::jsonb, 'WinnerTakesAll', '[]'::jsonb, false
                FROM "Tricounts" t;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                INSERT INTO "Profiles" ("Id", "TricountId", "Kind", "Name", "Chips", "Levels", "PayoutMode", "PrizePercents", "IsDeleted")
                SELECT gen_random_uuid(), "TricountId", 'Blinds', "Name", '[]'::jsonb, "Levels", "PayoutMode", "PrizePercents", "IsDeleted"
                FROM "Profiles" WHERE "Kind" = 'Table';
                UPDATE "Profiles" SET "Kind" = 'Chips', "Levels" = '[]'::jsonb WHERE "Kind" = 'Table';
                """);
        }
    }
}
