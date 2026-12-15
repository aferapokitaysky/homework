# Модель даних

**Статус:** реалізовані сутності наведені за EF Core моделлю/міграціями; окремо позначені проєктні сутності ще не існують у схемі.

## Core API — PostgreSQL

| Сутність | Основні поля та правила |
|---|---|
| `ApplicationUser` | Identity user з ID, email/username, display name, ролями, масивом рядків `Interests` і `ShowInterestsOnProfile` (boolean, default `false`); `Bio` — plain text до 280 символів; `AvatarObjectKey` — серверний ключ об'єкта WebP у приватному S3-сумісному сховищі; окремі `ContactEmail`, `ContactPhone`, `ContactTelegram` та `ShowContactsToFriendsAndParticipants` (default `false`) призначені лише для зв'язку, не для входу |
| `EventRecord` (`events`) | ID, organizer ID, назва, опис, категорія, місце-текст, округлені широта/довгота, час початку/кінця UTC, visibility, status, місткість |
| `ParticipationRequest` | ID, event ID, user ID, status і timestamps; приватний доступ перевіряється за схваленою заявкою; індекс `(UserId, Status, EventId)` підтримує серверну перевірку ACL профільних контактів |
| `SavedEvent` (`saved_events`) | `UserId` + `EventId` — складений первинний ключ; `SavedAt` — час збереження в UTC (у поточній EF-міграції колонка має саме це ім'я, без snake_case); обидва зовнішні ключі каскадно видаляються разом із користувачем або подією; індекс за `UserId` та `SavedAt` |
| `UserFollow` (`user_follows`) | `FollowerId` + `FollowedId` — складений ключ; самопідписка заборонена, видалення користувача каскадне |
| `Friendship` (`friendships`) | Упорядкована пара користувачів, ініціатор, статус і timestamps; одна пара має один запис дружби/запиту |
| `Report` (`reports`) | ID, reporter ID, target type/ID, reason, status, moderator, resolution і timestamps; рішення доступне лише поки статус `Open` |
| `ModerationDecisionAudit` (`moderation_decision_audits`) | ID, `ReportId`, `ActorId`, старий/новий статус і час UTC; обмеження `ReportId` → `reports.Id` без каскадного видалення, індекс за скаргою/часом/ID, PostgreSQL triggers забороняють `UPDATE`, `DELETE` і `TRUNCATE`; текст причини та обґрунтування не дублюються |
| `OutboxEvent` (`outbox_events`) | ID повідомлення, тип події, ID агрегату, необов'язковий ID адресата, timestamps, кількість спроб, lease, статус публікації та тип останньої помилки; атомарно створюється під час скасування події або рішення за заявкою |

`RefreshSession`, `Profile`, `Interest`, `UserInterest`, `Invitation`, `EventMember` та загальний `AuditLog` — проєктні сутності, яких немає в поточній схемі Core. Історія рішень щодо скарг зберігається окремо в `ModerationDecisionAudit`.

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

Видалення користувача має відкликати сесії, прибрати активні членства, видалити або анонімізувати профіль та запустити очищення медіа. `ModerationDecisionAudit` не має каскадних зовнішніх ключів і залишається незмінним при звичайних операціях застосунку; виняток — адміністративне обслуговування/видалення самої таблиці під час міграції. Строки зберігання історії, скарг і резервних копій треба визначити перед production.
