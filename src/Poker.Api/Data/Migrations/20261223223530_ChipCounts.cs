using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Poker.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class ChipCounts : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "FinalChipCounts",
                table: "GamePlayers",
                type: "jsonb",
                nullable: false,
                defaultValue: "[]"); // JSON válido para las filas que ya existen
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "FinalChipCounts",
                table: "GamePlayers");
        }
    }
}
