# Модель даних

**Статус:** реалізовані сутності наведені за EF Core моделлю/міграціями; окремо позначені проєктні сутності ще не існують у схемі.

## Core API — PostgreSQL

| Сутність | Основні поля та правила |
|---|---|
| `ApplicationUser` | Identity user з ID, email/username, display name, ролями та масивом рядків `Interests`; окремих таблиць профілю чи інтересів немає |
| `EventRecord` (`events`) | ID, organizer ID, назва, опис, категорія, місце-текст, округлені широта/довгота, час початку/кінця UTC, visibility, status, місткість |
| `ParticipationRequest` | ID, event ID, user ID, status і timestamps; приватний доступ перевіряється за схваленою заявкою |
| `SavedEvent` (`saved_events`) | `UserId` + `EventId` — складений первинний ключ; `SavedAt` — час збереження в UTC (у поточній EF-міграції колонка має саме це ім'я, без snake_case); обидва зовнішні ключі каскадно видаляються разом із користувачем або подією; індекс за `UserId` та `SavedAt` |
| `UserFollow` (`user_follows`) | `FollowerId` + `FollowedId` — складений ключ; самопідписка заборонена, видалення користувача каскадне |
| `Friendship` (`friendships`) | Упорядкована пара користувачів, ініціатор, статус і timestamps; одна пара має один запис дружби/запиту |
| `Report` | ID, reporter ID, target type/ID, reason, status, moderator, resolution і timestamps |
| `OutboxEvent` (`outbox_events`) | ID повідомлення, тип події, ID агрегату, необов'язковий ID адресата, timestamps, кількість спроб, lease, статус публікації та тип останньої помилки; атомарно створюється під час скасування події або рішення за заявкою |

`RefreshSession`, `Profile`, `Interest`, `UserInterest`, `Invitation`, `EventMember`, `ModerationAction` та `AuditLog` — проєктні сутності, яких немає в поточній схемі Core.

## Realtime service — схема PostgreSQL `realtime`

| Сутність | Основні поля та правила |
|---|---|
| `ChatMessage` | ID, event ID, sender ID, content, created UTC, client message ID; унікальний індекс event/sender/client ID |
| `Notification` | Запланована сутність; не створюється поточною реалізацією Realtime |
| `ProcessedDomainEvent` (`processed_domain_events`) | ID повідомлення та час обробки; унікальний ID запобігає повторному надсиланню рішення за заявкою після успішного commit; не містить payload або історії сповіщень |

У поточному Compose Realtime підключається до окремої бази `poruch_realtime` окремим користувачем; Core та Realtime не мають спільних таблиць або облікових даних. AI-сервіс не має бази даних у MVP. Redis використовується для розподіленого rate limit і SignalR backplane; PostgreSQL лишається джерелом істини для повідомлень.

## Просторові дані

Координати зберігаються в типі, придатному для геопошуку PostgreSQL. Рішення щодо PostGIS extension і міграції координат слід перевірити в Docker-образі бази до реалізації. Публічні результати використовують округлену координату; приватна адреса не включається у звичайний `GET /events`.

## Каскадне видалення та аудит

Видалення користувача має відкликати сесії, прибрати активні членства, видалити або анонімізувати профіль та запустити очищення медіа. Історію модераційних рішень і необхідні записи аудиту зберігають лише в узгодженому обсязі. Політики зберігання повідомлень, скарг і резервних копій треба визначити перед production.
