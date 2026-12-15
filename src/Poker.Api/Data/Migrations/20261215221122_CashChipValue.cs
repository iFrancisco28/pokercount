using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Poker.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class CashChipValue : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "AcceptChipMismatch",
                table: "Games",
                type: "boolean",
                nullable: false,
                defaultValue: false);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "AcceptChipMismatch",
                table: "Games");
        }
    }
}
