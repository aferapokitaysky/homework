using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Poruch.CoreApi.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddSocialRelationships : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "friendships",
                columns: table => new
                {
                    UserIdA = table.Column<Guid>(type: "uuid", nullable: false),
                    UserIdB = table.Column<Guid>(type: "uuid", nullable: false),
                    RequestedByUserId = table.Column<Guid>(type: "uuid", nullable: false),
                    Status = table.Column<int>(type: "integer", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_friendships", x => new { x.UserIdA, x.UserIdB });
                    table.CheckConstraint("CK_friendships_ordered_pair", "\"UserIdA\" < \"UserIdB\"");
                    table.CheckConstraint("CK_friendships_requester_in_pair", "\"RequestedByUserId\" = \"UserIdA\" OR \"RequestedByUserId\" = \"UserIdB\"");
                    table.ForeignKey(
                        name: "FK_friendships_AspNetUsers_RequestedByUserId",
                        column: x => x.RequestedByUserId,
                        principalTable: "AspNetUsers",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_friendships_AspNetUsers_UserIdA",
                        column: x => x.UserIdA,
                        principalTable: "AspNetUsers",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_friendships_AspNetUsers_UserIdB",
                        column: x => x.UserIdB,
                        principalTable: "AspNetUsers",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "user_follows",
                columns: table => new
                {
                    FollowerId = table.Column<Guid>(type: "uuid", nullable: false),
                    FollowedId = table.Column<Guid>(type: "uuid", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_user_follows", x => new { x.FollowerId, x.FollowedId });
                    table.CheckConstraint("CK_user_follows_no_self_follow", "\"FollowerId\" <> \"FollowedId\"");
                    table.ForeignKey(
                        name: "FK_user_follows_AspNetUsers_FollowedId",
                        column: x => x.FollowedId,
                        principalTable: "AspNetUsers",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_user_follows_AspNetUsers_FollowerId",
                        column: x => x.FollowerId,
                        principalTable: "AspNetUsers",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_friendships_RequestedByUserId",
                table: "friendships",
                column: "RequestedByUserId");

            migrationBuilder.CreateIndex(
                name: "IX_friendships_UserIdA_Status_UpdatedAt",
                table: "friendships",
                columns: new[] { "UserIdA", "Status", "UpdatedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_friendships_UserIdB_Status_UpdatedAt",
                table: "friendships",
                columns: new[] { "UserIdB", "Status", "UpdatedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_user_follows_FollowedId_CreatedAt",
                table: "user_follows",
                columns: new[] { "FollowedId", "CreatedAt" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "friendships");

            migrationBuilder.DropTable(
                name: "user_follows");
        }
    }
}
