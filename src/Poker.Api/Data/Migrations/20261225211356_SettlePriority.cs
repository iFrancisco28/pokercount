using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Poker.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class SettlePriority : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "PriorityPersonId",
                table: "Tricounts",
                type: "uuid",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "PriorityPersonId",
                table: "Tricounts");
        }
    }
}
