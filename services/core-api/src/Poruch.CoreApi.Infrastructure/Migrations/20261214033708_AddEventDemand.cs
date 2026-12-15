using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Poruch.CoreApi.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddEventDemand : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "event_demands",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Title = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    TitleKey = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    Category = table.Column<string>(type: "character varying(60)", maxLength: 60, nullable: false),
                    CategoryKey = table.Column<string>(type: "character varying(60)", maxLength: 60, nullable: false),
                    City = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    CityKey = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    CreatedByUserId = table.Column<Guid>(type: "uuid", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_event_demands", x => x.Id);
                    table.CheckConstraint("CK_event_demands_category_key_not_empty", "char_length(\"CategoryKey\") >= 2");
                    table.CheckConstraint("CK_event_demands_city_key_not_empty", "char_length(\"CityKey\") >= 2");
                    table.CheckConstraint("CK_event_demands_title_key_not_empty", "char_length(\"TitleKey\") >= 3");
                    table.ForeignKey(
                        name: "FK_event_demands_AspNetUsers_CreatedByUserId",
                        column: x => x.CreatedByUserId,
                        principalTable: "AspNetUsers",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "event_demand_votes",
                columns: table => new
                {
                    EventDemandId = table.Column<Guid>(type: "uuid", nullable: false),
                    UserId = table.Column<Guid>(type: "uuid", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_event_demand_votes", x => new { x.EventDemandId, x.UserId });
                    table.ForeignKey(
                        name: "FK_event_demand_votes_AspNetUsers_UserId",
                        column: x => x.UserId,
                        principalTable: "AspNetUsers",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_event_demand_votes_event_demands_EventDemandId",
                        column: x => x.EventDemandId,
                        principalTable: "event_demands",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_event_demand_votes_UserId_CreatedAt",
                table: "event_demand_votes",
                columns: new[] { "UserId", "CreatedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_event_demands_CityKey_CategoryKey_CreatedAt",
                table: "event_demands",
                columns: new[] { "CityKey", "CategoryKey", "CreatedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_event_demands_CityKey_CategoryKey_TitleKey",
                table: "event_demands",
                columns: new[] { "CityKey", "CategoryKey", "TitleKey" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_event_demands_CreatedByUserId",
                table: "event_demands",
                column: "CreatedByUserId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "event_demand_votes");

            migrationBuilder.DropTable(
                name: "event_demands");
        }
    }
}
