# Модель даних

**Статус:** концептуальна модель до створення EF Core migrations.

## Core API — PostgreSQL

| Сутність | Основні поля та правила |
|---|---|
| `User` | ID, нормалізований email (унікальний), хеш пароля/зовнішній провайдер, статус, дата створення |
| `RefreshSession` | ID, user ID, хеш refresh token, сімейство ротації, строк дії, відкликання |
| `Profile` | user ID, ім'я для показу, опис, аватар asset ID, налаштування геоприватності |
| `Interest` | ID, унікальна назва/slug категорії |
| `UserInterest` | user ID + interest ID, складений унікальний ключ |
| `Event` | ID, organizer ID, назва, опис, category, start/end UTC, visibility, status, місткість |
| `EventLocation` | event ID, публічна округлена точка та захищена точна координата; точне поле повертається лише після policy check |
| `ParticipationRequest` | ID, event ID, user ID, status, timestamps; унікальна активна заявка на пару event/user |
| `Invitation` | ID, event ID, invited user ID, inviter ID, status, expiration |
| `EventMember` | event ID, user ID, role, status; членство має бути схваленим для доступу до приватних даних і чату |
| `Report` | ID, reporter ID, target type/ID, reason, status, timestamps |
| `ModerationAction` | ID, moderator ID, report ID, action, reason, timestamps |
| `AuditLog` | actor ID, action, target, correlation ID, мінімальні метадані без секретів |
| `OutboxEvent` | event ID, type/version, мінімальний payload, occurred/published timestamps, retry count |

## Realtime service — окрема база PostgreSQL

| Сутність | Основні поля та правила |
|---|---|
| `Message` | ID, event ID, sender ID, content, created UTC, client message ID; унікальність event/sender/client ID для захисту від повторів |
| `Notification` | ID, recipient ID, type, мінімальний payload, read/created timestamps |
| `ProcessedEvent` | RabbitMQ event ID, processed timestamp; unique event ID для ідемпотентності consumer |

AI-сервіс не має бази даних у MVP. Core API надсилає кандидатний контекст по внутрішньому HTTP endpoint. Redis використовується тільки як кеш, rate-limit store та SignalR backplane; Postgres лишається джерелом істини.

## Просторові дані

Координати зберігаються в типі, придатному для геопошуку PostgreSQL. Рішення щодо PostGIS extension і міграції координат слід перевірити в Docker-образі бази до реалізації. Публічні результати використовують округлену координату; приватна адреса не включається у звичайний `GET /events`.

## Каскадне видалення та аудит

Видалення користувача має відкликати сесії, прибрати активні членства, видалити або анонімізувати профіль та запустити очищення медіа. Історію модераційних рішень і необхідні записи аудиту зберігають лише в узгодженому обсязі. Політики зберігання повідомлень, скарг і резервних копій треба визначити перед production.
