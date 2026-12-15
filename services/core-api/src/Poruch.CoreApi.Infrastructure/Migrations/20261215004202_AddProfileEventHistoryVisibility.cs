using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Poruch.CoreApi.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddProfileEventHistoryVisibility : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "ShowEventHistoryOnProfile",
                table: "AspNetUsers",
                type: "boolean",
                nullable: false,
                defaultValue: false);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "ShowEventHistoryOnProfile",
                table: "AspNetUsers");
        }
    }
}
