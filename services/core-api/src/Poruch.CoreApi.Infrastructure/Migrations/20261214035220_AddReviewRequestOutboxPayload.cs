using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Poruch.CoreApi.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddReviewRequestOutboxPayload : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Payload",
                table: "outbox_events",
                type: "jsonb",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_outbox_events_AggregateId_RecipientUserId",
                table: "outbox_events",
                columns: new[] { "AggregateId", "RecipientUserId" },
                unique: true,
                filter: "\"EventType\" = 'review.requested'");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_outbox_events_AggregateId_RecipientUserId",
                table: "outbox_events");

            migrationBuilder.DropColumn(
                name: "Payload",
                table: "outbox_events");
        }
    }
}
