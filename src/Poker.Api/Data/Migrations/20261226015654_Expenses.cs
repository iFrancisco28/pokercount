using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Poker.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class Expenses : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "IsArchived",
                table: "People",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "Category",
                table: "Movements",
                type: "character varying(20)",
                maxLength: 20,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Currency",
                table: "Movements",
                type: "character varying(3)",
                maxLength: 3,
                nullable: true);

            migrationBuilder.AddColumn<long>(
                name: "OriginalCents",
                table: "Movements",
                type: "bigint",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "PaidByPersonId",
                table: "Movements",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "PhotoAt",
                table: "Movements",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "Rate",
                table: "Movements",
                type: "numeric(18,8)",
                precision: 18,
                scale: 8,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Shares",
                table: "Movements",
                type: "jsonb",
                nullable: false,
                defaultValue: "[]"); // JSON válido para las filas que ya existen

            migrationBuilder.AddColumn<string>(
                name: "SplitMode",
                table: "Movements",
                type: "character varying(20)",
                maxLength: 20,
                nullable: true);

            migrationBuilder.AddColumn<long>(
                name: "TotalCents",
                table: "Movements",
                type: "bigint",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "ReceiptPhotos",
                columns: table => new
                {
                    MovementId = table.Column<Guid>(type: "uuid", nullable: false),
                    TricountId = table.Column<Guid>(type: "uuid", nullable: false),
                    Bytes = table.Column<byte[]>(type: "bytea", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ReceiptPhotos", x => x.MovementId);
                });

            migrationBuilder.CreateIndex(
                name: "IX_ReceiptPhotos_TricountId",
                table: "ReceiptPhotos",
                column: "TricountId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "ReceiptPhotos");

            migrationBuilder.DropColumn(
                name: "IsArchived",
                table: "People");

            migrationBuilder.DropColumn(
                name: "Category",
                table: "Movements");

            migrationBuilder.DropColumn(
                name: "Currency",
                table: "Movements");

            migrationBuilder.DropColumn(
                name: "OriginalCents",
                table: "Movements");

            migrationBuilder.DropColumn(
                name: "PaidByPersonId",
                table: "Movements");

            migrationBuilder.DropColumn(
                name: "PhotoAt",
                table: "Movements");

            migrationBuilder.DropColumn(
                name: "Rate",
                table: "Movements");

            migrationBuilder.DropColumn(
                name: "Shares",
                table: "Movements");

            migrationBuilder.DropColumn(
                name: "SplitMode",
                table: "Movements");

            migrationBuilder.DropColumn(
                name: "TotalCents",
                table: "Movements");
        }
    }
}
