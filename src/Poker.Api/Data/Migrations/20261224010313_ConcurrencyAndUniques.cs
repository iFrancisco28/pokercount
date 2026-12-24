using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Poker.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class ConcurrencyAndUniques : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_People_TricountId_AccountEmail",
                table: "People");

            migrationBuilder.DropIndex(
                name: "IX_Movements_GameId",
                table: "Movements");

            // Antes de exigir que no haya repetidos, se arreglan los que pudiera haber por dos móviles a la vez. No se borra nada:
            // la cuenta se queda en una sola persona y el movimiento repetido de una partida pasa a borrados.
            migrationBuilder.Sql("""
                UPDATE "People" p SET "AccountEmail" = NULL
                WHERE p."AccountEmail" IS NOT NULL AND EXISTS (
                    SELECT 1 FROM "People" o WHERE o."TricountId" = p."TricountId" AND o."AccountEmail" = p."AccountEmail"
                        AND NOT o."IsDeleted" AND (p."IsDeleted" OR o."Id" < p."Id"));
                UPDATE "Movements" m SET "GameId" = NULL, "IsDeleted" = TRUE
                WHERE m."GameId" IS NOT NULL AND EXISTS (
                    SELECT 1 FROM "Movements" o WHERE o."GameId" = m."GameId" AND (o."CreatedAt", o."Id") < (m."CreatedAt", m."Id"));
                """);

            migrationBuilder.AddColumn<int>(
                name: "Revision",
                table: "Games",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.CreateIndex(
                name: "IX_People_AccountEmail",
                table: "People",
                column: "AccountEmail");

            migrationBuilder.CreateIndex(
                name: "IX_People_TricountId_AccountEmail",
                table: "People",
                columns: new[] { "TricountId", "AccountEmail" },
                unique: true,
                filter: "\"AccountEmail\" IS NOT NULL AND NOT \"IsDeleted\"");

            migrationBuilder.CreateIndex(
                name: "IX_Movements_GameId",
                table: "Movements",
                column: "GameId",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_People_AccountEmail",
                table: "People");

            migrationBuilder.DropIndex(
                name: "IX_People_TricountId_AccountEmail",
                table: "People");

            migrationBuilder.DropIndex(
                name: "IX_Movements_GameId",
                table: "Movements");

            migrationBuilder.DropColumn(
                name: "Revision",
                table: "Games");

            migrationBuilder.CreateIndex(
                name: "IX_People_TricountId_AccountEmail",
                table: "People",
                columns: new[] { "TricountId", "AccountEmail" });

            migrationBuilder.CreateIndex(
                name: "IX_Movements_GameId",
                table: "Movements",
                column: "GameId");
        }
    }
}
