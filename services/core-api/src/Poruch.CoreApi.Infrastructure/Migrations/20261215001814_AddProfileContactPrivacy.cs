using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Poruch.CoreApi.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddProfileContactPrivacy : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "ContactEmail",
                table: "AspNetUsers",
                type: "character varying(254)",
                maxLength: 254,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ContactPhone",
                table: "AspNetUsers",
                type: "character varying(16)",
                maxLength: 16,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ContactTelegram",
                table: "AspNetUsers",
                type: "character varying(33)",
                maxLength: 33,
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "ShowContactsToFriendsAndParticipants",
                table: "AspNetUsers",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.CreateIndex(
                name: "IX_participation_requests_UserId_Status_EventId",
                table: "participation_requests",
                columns: new[] { "UserId", "Status", "EventId" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_participation_requests_UserId_Status_EventId",
                table: "participation_requests");

            migrationBuilder.DropColumn(
                name: "ContactEmail",
                table: "AspNetUsers");

            migrationBuilder.DropColumn(
                name: "ContactPhone",
                table: "AspNetUsers");

            migrationBuilder.DropColumn(
                name: "ContactTelegram",
                table: "AspNetUsers");

            migrationBuilder.DropColumn(
                name: "ShowContactsToFriendsAndParticipants",
                table: "AspNetUsers");
        }
    }
}
