# Модель даних

**Статус:** модель Core API; для реалізованих сутностей перевіряйте EF Core migrations.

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
| `SavedEvent` (`saved_events`) | `UserId` + `EventId` — складений первинний ключ; `SavedAt` — час збереження в UTC (у поточній EF-міграції колонка має саме це ім'я, без snake_case); обидва зовнішні ключі каскадно видаляються разом із користувачем або подією; індекс за `UserId` та `SavedAt` |
| `Report` | ID, reporter ID, target type/ID, reason, status, timestamps |
| `ModerationAction` | ID, moderator ID, report ID, action, reason, timestamps |
| `AuditLog` | actor ID, action, target, correlation ID, мінімальні метадані без секретів |
| `OutboxEvent` | event ID, type/version, мінімальний payload, occurred/published timestamps, retry count |

## Realtime service — схема PostgreSQL `realtime`

| Сутність | Основні поля та правила |
|---|---|
| `ChatMessage` | ID, event ID, sender ID, content, created UTC, client message ID; унікальний індекс event/sender/client ID |
| `Notification` | Запланована сутність; не створюється поточною реалізацією Realtime |
| `ProcessedEvent` | Запланована сутність для майбутнього consumer; RabbitMQ consumer у Realtime поки відсутній |

У поточному Compose Realtime підключається до окремої бази `poruch_realtime` окремим користувачем; Core та Realtime не мають спільних таблиць або облікових даних. AI-сервіс не має бази даних у MVP. Redis використовується для розподіленого rate limit і SignalR backplane; PostgreSQL лишається джерелом істини для повідомлень.

## Просторові дані

Координати зберігаються в типі, придатному для геопошуку PostgreSQL. Рішення щодо PostGIS extension і міграції координат слід перевірити в Docker-образі бази до реалізації. Публічні результати використовують округлену координату; приватна адреса не включається у звичайний `GET /events`.

## Каскадне видалення та аудит

Видалення користувача має відкликати сесії, прибрати активні членства, видалити або анонімізувати профіль та запустити очищення медіа. Історію модераційних рішень і необхідні записи аудиту зберігають лише в узгодженому обсязі. Політики зберігання повідомлень, скарг і резервних копій треба визначити перед production.
