using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Poruch.Realtime.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddNotificationEventId : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "event_id",
                schema: "realtime",
                table: "user_notifications",
                type: "uuid",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "event_id",
                schema: "realtime",
                table: "user_notifications");
        }
    }
}
