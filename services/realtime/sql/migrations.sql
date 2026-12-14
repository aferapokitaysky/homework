CREATE TABLE IF NOT EXISTS "__EFMigrationsHistory" (
    "MigrationId" character varying(150) NOT NULL,
    "ProductVersion" character varying(32) NOT NULL,
    CONSTRAINT "PK___EFMigrationsHistory" PRIMARY KEY ("MigrationId")
);

START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261213205058_InitialRealtime') THEN
        IF NOT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname = 'realtime') THEN
            CREATE SCHEMA realtime;
        END IF;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261213205058_InitialRealtime') THEN
    CREATE TABLE realtime.chat_messages (
        id uuid NOT NULL,
        event_id uuid NOT NULL,
        sender_id character varying(200) NOT NULL,
        client_message_id uuid NOT NULL,
        content character varying(4096) NOT NULL,
        created_at timestamp with time zone NOT NULL,
        CONSTRAINT "PK_chat_messages" PRIMARY KEY (id)
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261213205058_InitialRealtime') THEN
    CREATE INDEX ix_chat_messages_event_created_id ON realtime.chat_messages (event_id, created_at, id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261213205058_InitialRealtime') THEN
    CREATE UNIQUE INDEX ux_chat_messages_event_sender_client ON realtime.chat_messages (event_id, sender_id, client_message_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261213205058_InitialRealtime') THEN
    INSERT INTO "__EFMigrationsHistory" ("MigrationId", "ProductVersion")
    VALUES ('20261213205058_InitialRealtime', '10.0.16');
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261214005327_AddProcessedDomainEvents') THEN
    CREATE TABLE realtime.processed_domain_events (
        id uuid NOT NULL,
        processed_at timestamp with time zone NOT NULL,
        CONSTRAINT "PK_processed_domain_events" PRIMARY KEY (id)
    );
    INSERT INTO "__EFMigrationsHistory" ("MigrationId", "ProductVersion")
    VALUES ('20261214005327_AddProcessedDomainEvents', '10.0.16');
    END IF;
END $EF$;
COMMIT;
