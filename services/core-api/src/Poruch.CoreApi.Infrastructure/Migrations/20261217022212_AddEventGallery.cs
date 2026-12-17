using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Poruch.CoreApi.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddEventGallery : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid[]>(
                name: "GalleryPhotoIds",
                table: "events",
                type: "uuid[]",
                nullable: false,
                defaultValue: new Guid[0]);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "GalleryPhotoIds",
                table: "events");
        }
    }
}
