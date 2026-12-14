using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Poruch.CoreApi.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddModerationDecisionAudit : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "moderation_decision_audits",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    ReportId = table.Column<Guid>(type: "uuid", nullable: false),
                    ActorId = table.Column<Guid>(type: "uuid", nullable: false),
                    OldStatus = table.Column<int>(type: "integer", nullable: false),
                    NewStatus = table.Column<int>(type: "integer", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_moderation_decision_audits", x => x.Id);
                    table.CheckConstraint("CK_moderation_audits_new_status_terminal", "\"NewStatus\" IN (1, 2)");
                    table.CheckConstraint("CK_moderation_audits_old_status_open", "\"OldStatus\" = 0");
                    table.ForeignKey(
                        name: "FK_moderation_decision_audits_reports_ReportId",
                        column: x => x.ReportId,
                        principalTable: "reports",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_moderation_decision_audits_ReportId_CreatedAt_Id",
                table: "moderation_decision_audits",
                columns: new[] { "ReportId", "CreatedAt", "Id" });

            migrationBuilder.Sql("""
                CREATE FUNCTION reject_moderation_decision_audit_mutation()
                RETURNS trigger
                LANGUAGE plpgsql
                AS $$
                BEGIN
                    RAISE EXCEPTION 'moderation decision audit is append-only';
                END;
                $$;

                CREATE TRIGGER moderation_decision_audits_append_only
                BEFORE UPDATE OR DELETE ON moderation_decision_audits
                FOR EACH ROW EXECUTE FUNCTION reject_moderation_decision_audit_mutation();

                CREATE TRIGGER moderation_decision_audits_no_truncate
                BEFORE TRUNCATE ON moderation_decision_audits
                FOR EACH STATEMENT EXECUTE FUNCTION reject_moderation_decision_audit_mutation();
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("DROP TRIGGER IF EXISTS moderation_decision_audits_append_only ON moderation_decision_audits;");
            migrationBuilder.Sql("DROP TRIGGER IF EXISTS moderation_decision_audits_no_truncate ON moderation_decision_audits;");
            migrationBuilder.DropTable(
                name: "moderation_decision_audits");
            migrationBuilder.Sql("DROP FUNCTION IF EXISTS reject_moderation_decision_audit_mutation();");
        }
    }
}
