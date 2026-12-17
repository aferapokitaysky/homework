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
COMMIT;

START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261214005327_AddProcessedDomainEvents') THEN
    CREATE TABLE realtime.processed_domain_events (
        id uuid NOT NULL,
        processed_at timestamp with time zone NOT NULL,
        CONSTRAINT "PK_processed_domain_events" PRIMARY KEY (id)
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261214005327_AddProcessedDomainEvents') THEN
    INSERT INTO "__EFMigrationsHistory" ("MigrationId", "ProductVersion")
    VALUES ('20261214005327_AddProcessedDomainEvents', '10.0.16');
    END IF;
END $EF$;
COMMIT;

START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261216144728_AddUserNotifications') THEN
    CREATE TABLE realtime.user_notifications (
        id uuid NOT NULL,
        user_id uuid NOT NULL,
        kind character varying(40) NOT NULL,
        target_id uuid NOT NULL,
        title character varying(200),
        created_at timestamp with time zone NOT NULL,
        read_at timestamp with time zone,
        CONSTRAINT "PK_user_notifications" PRIMARY KEY (id)
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261216144728_AddUserNotifications') THEN
    CREATE INDEX "IX_user_notifications_user_id_created_at_id" ON realtime.user_notifications (user_id, created_at, id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261216144728_AddUserNotifications') THEN
    INSERT INTO "__EFMigrationsHistory" ("MigrationId", "ProductVersion")
    VALUES ('20261216144728_AddUserNotifications', '10.0.16');
    END IF;
END $EF$;
COMMIT;

START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261216145325_AddWebPush') THEN
    CREATE TABLE realtime.push_subscriptions (
        "Id" uuid NOT NULL,
        "UserId" uuid NOT NULL,
        "Endpoint" character varying(2048) NOT NULL,
        "P256dh" character varying(100) NOT NULL,
        "Auth" character varying(100) NOT NULL,
        CONSTRAINT "PK_push_subscriptions" PRIMARY KEY ("Id")
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261216145325_AddWebPush') THEN
    CREATE TABLE realtime.push_deliveries (
        "NotificationId" uuid NOT NULL,
        "SubscriptionId" uuid NOT NULL,
        "Attempts" integer NOT NULL,
        "NextAttempt" timestamp with time zone NOT NULL,
        CONSTRAINT "PK_push_deliveries" PRIMARY KEY ("NotificationId", "SubscriptionId"),
        CONSTRAINT "FK_push_deliveries_push_subscriptions_SubscriptionId" FOREIGN KEY ("SubscriptionId") REFERENCES realtime.push_subscriptions ("Id") ON DELETE CASCADE,
        CONSTRAINT "FK_push_deliveries_user_notifications_NotificationId" FOREIGN KEY ("NotificationId") REFERENCES realtime.user_notifications (id) ON DELETE CASCADE
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261216145325_AddWebPush') THEN
    CREATE INDEX "IX_push_deliveries_NextAttempt" ON realtime.push_deliveries ("NextAttempt");
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261216145325_AddWebPush') THEN
    CREATE INDEX "IX_push_deliveries_SubscriptionId" ON realtime.push_deliveries ("SubscriptionId");
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261216145325_AddWebPush') THEN
    CREATE UNIQUE INDEX "IX_push_subscriptions_Endpoint" ON realtime.push_subscriptions ("Endpoint");
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261216145325_AddWebPush') THEN
    CREATE INDEX "IX_push_subscriptions_UserId" ON realtime.push_subscriptions ("UserId");
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261216145325_AddWebPush') THEN
    INSERT INTO "__EFMigrationsHistory" ("MigrationId", "ProductVersion")
    VALUES ('20261216145325_AddWebPush', '10.0.16');
    END IF;
END $EF$;
COMMIT;

START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261216205750_AddNotificationEventId') THEN
    ALTER TABLE realtime.user_notifications ADD event_id uuid;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261216205750_AddNotificationEventId') THEN
    INSERT INTO "__EFMigrationsHistory" ("MigrationId", "ProductVersion")
    VALUES ('20261216205750_AddNotificationEventId', '10.0.16');
    END IF;
END $EF$;
COMMIT;
