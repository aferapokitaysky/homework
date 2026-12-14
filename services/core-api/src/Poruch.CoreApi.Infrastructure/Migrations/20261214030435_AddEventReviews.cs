using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Poruch.CoreApi.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddEventReviews : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "CompletionRecordedAt",
                table: "events",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "event_review_eligibilities",
                columns: table => new
                {
                    EventId = table.Column<Guid>(type: "uuid", nullable: false),
                    UserId = table.Column<Guid>(type: "uuid", nullable: false),
                    RecordedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_event_review_eligibilities", x => new { x.EventId, x.UserId });
                    table.ForeignKey(
                        name: "FK_event_review_eligibilities_AspNetUsers_UserId",
                        column: x => x.UserId,
                        principalTable: "AspNetUsers",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_event_review_eligibilities_events_EventId",
                        column: x => x.EventId,
                        principalTable: "events",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "event_reviews",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    EventId = table.Column<Guid>(type: "uuid", nullable: false),
                    UserId = table.Column<Guid>(type: "uuid", nullable: false),
                    EventRating = table.Column<int>(type: "integer", nullable: false),
                    OrganizerRating = table.Column<int>(type: "integer", nullable: false),
                    Comment = table.Column<string>(type: "text", nullable: true),
                    Visibility = table.Column<int>(type: "integer", nullable: false),
                    ModerationStatus = table.Column<int>(type: "integer", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    ModeratorId = table.Column<Guid>(type: "uuid", nullable: true),
                    ModeratedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_event_reviews", x => x.Id);
                    table.CheckConstraint("CK_event_reviews_comment_length", "\"Comment\" IS NULL OR char_length(\"Comment\") <= 2000");
                    table.CheckConstraint("CK_event_reviews_event_rating", "\"EventRating\" BETWEEN 1 AND 5");
                    table.CheckConstraint("CK_event_reviews_organizer_rating", "\"OrganizerRating\" BETWEEN 1 AND 5");
                    table.ForeignKey(
                        name: "FK_event_reviews_AspNetUsers_ModeratorId",
                        column: x => x.ModeratorId,
                        principalTable: "AspNetUsers",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.SetNull);
                    table.ForeignKey(
                        name: "FK_event_reviews_AspNetUsers_UserId",
                        column: x => x.UserId,
                        principalTable: "AspNetUsers",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_event_reviews_events_EventId",
                        column: x => x.EventId,
                        principalTable: "events",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_outbox_events_AggregateId_EventType",
                table: "outbox_events",
                columns: new[] { "AggregateId", "EventType" },
                unique: true,
                filter: "\"EventType\" = 'event.completed'");

            migrationBuilder.CreateIndex(
                name: "IX_events_Status_EndsAt_CompletionRecordedAt",
                table: "events",
                columns: new[] { "Status", "EndsAt", "CompletionRecordedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_event_review_eligibilities_UserId_RecordedAt",
                table: "event_review_eligibilities",
                columns: new[] { "UserId", "RecordedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_event_reviews_EventId_UserId",
                table: "event_reviews",
                columns: new[] { "EventId", "UserId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_event_reviews_EventId_Visibility_ModerationStatus_CreatedAt",
                table: "event_reviews",
                columns: new[] { "EventId", "Visibility", "ModerationStatus", "CreatedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_event_reviews_ModeratorId_ModeratedAt",
                table: "event_reviews",
                columns: new[] { "ModeratorId", "ModeratedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_event_reviews_UserId",
                table: "event_reviews",
                column: "UserId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "event_review_eligibilities");

            migrationBuilder.DropTable(
                name: "event_reviews");

            migrationBuilder.DropIndex(
                name: "IX_outbox_events_AggregateId_EventType",
                table: "outbox_events");

            migrationBuilder.DropIndex(
                name: "IX_events_Status_EndsAt_CompletionRecordedAt",
                table: "events");

            migrationBuilder.DropColumn(
                name: "CompletionRecordedAt",
                table: "events");
        }
    }
}
