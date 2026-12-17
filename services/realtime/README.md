# Realtime-сервіс

ASP.NET Core SignalR-сервіс чату подій. Повідомлення зберігаються в PostgreSQL у схемі `realtime`; Redis забезпечує SignalR backplane та розподілений ліміт надсилання.

## Запуск через кореневий Compose

Кореневий Compose збирає сервіс із контекстом `./services/realtime` та файлом `Dockerfile`. Контейнер слухає `8081`; Core API доступний як `core-api:8080`, PostgreSQL — `postgres`, Redis — `redis`.

### Конфігураційні ключі

Compose передає змінні .NET; `__` розділяє секції. Значення з `appsettings.json` є локальними defaults.

| Ключ середовища | Призначення | Значення у кореневому Compose або default |
|---|---|---|
| `ConnectionStrings__Realtime` | Обов'язкове підключення до окремої БД Realtime | Compose: `Host=postgres;Port=5432;Database=poruch_realtime;Username=${POSTGRES_REALTIME_USER};Password=${POSTGRES_REALTIME_PASSWORD}` |
| `ConnectionStrings__Redis` | Redis для SignalR backplane та rate limit | Compose: `redis:6379,password=${REDIS_PASSWORD},abortConnect=false` |
| `Realtime__ConnectionLimitKey` | HMAC-ключ для приховування ID акаунта у ключах Redis | Compose: `REALTIME_CONNECTION_LIMIT_KEY`; локально за замовчуванням використовується `INTERNAL_SERVICE_TOKEN` |
| `Core__BaseUrl` | Core API для JWKS і перевірки членства | Compose: `http://core-api:8080`; такий самий default у `appsettings.json` |
| `Auth__JwksPath` | Шлях до Core JWKS | Compose і default: `/api/v1/.well-known/jwks.json` |
| `Auth__Issuer` | Очікуваний JWT issuer | Default: `poruch-core-api` |
| `Auth__Audience` | Очікувана JWT audience | Default: `poruch-realtime` |
| `Core__ServiceToken` | Обов'язковий секрет для заголовка `X-Service-Token` | Compose передає значення `${INTERNAL_SERVICE_TOKEN}` з кореневого `.env`; fallback-ключа немає |
| `AllowedOrigins__0` | Основний дозволений CORS origin | Compose: `http://localhost:${GATEWAY_PORT:-8080}` |
| `AllowedOrigins__1` | Додатковий дозволений CORS origin | Compose: `http://localhost:3000` |
| `ASPNETCORE_URLS` | Адреса прослуховування контейнера | Compose: `http://+:8081` |
| `Auth__Cookie__Enabled` | Увімкнення Identity cookie | Default: `false` |
| `Auth__Cookie__KeyDirectory` | Спільне сховище Data Protection keys | Не задано; потрібне лише для cookie |
| `Auth__Cookie__ApplicationName` | Спільне Data Protection application name | Не задано; потрібне лише для cookie |
| `Database__ApplyMigrations` | Застосування EF Core migrations під час запуску | Default: `true` |

Кореневий `.env` має містити `INTERNAL_SERVICE_TOKEN`; Compose передає його як `Core__ServiceToken`. Сервіс завершує запуск, якщо `Core__ServiceToken` відсутній. У Production токен і `Realtime__ConnectionLimitKey` мають містити щонайменше 32 символи. Окремий ключ ліміту має бути однаковим на всіх репліках і стабільним під час ротації `Core__ServiceToken`.

PostgreSQL init script створює окрему базу `poruch_realtime` та користувача з `POSTGRES_REALTIME_USER` і `POSTGRES_REALTIME_PASSWORD`. Realtime використовує цю базу через обов'язковий `ConnectionStrings__Realtime`; таблиця повідомлень розташована в схемі `realtime`.

## Автентифікація

- JWT перевіряється за RSA ключами з Core JWKS, issuer `poruch-core-api`, audience `poruch-realtime`; дозволений лише RS256.
- `Authorization: Bearer` використовується для REST і SignalR.
- Query token `access_token` приймається лише на `/hubs/events`.
- Cookie `poruch.session` вимкнена за замовчуванням. Її можна ввімкнути лише якщо Core і Realtime ділять Data Protection keys, application name і схему `Identity.Application`. Cookie ticket також має містити `access_token`, потрібний для Core membership gate. Якщо умови не виконуються, використовуй bearer.

Для SignalR handshake і negotiate на `/hubs/events` Realtime окремо перевіряє `Origin`: якщо заголовок присутній, його scheme, hostname та ефективний port мають точно збігатися з одним `AllowedOrigins`. Підрядкові збіги, шляхи, облікові дані, query, fragment, `null` і кілька origin відхиляються відповіддю 403. Відсутній `Origin` дозволений лише запиту з `Authorization: Bearer`, щоб підтримати native-клієнти; cookie- та query-token підключення без Origin відхиляються. Allowlist задається явними origin без wildcard.

Gateway access log записує метод, `$uri` без query string і протокол. Він не записує `$request` чи `Referer`, щоб `access_token` та інші query-параметри не потрапляли до access log.

## Перевірка членства у Core

Перед `JoinEvent` і кожним `SendMessage` Realtime викликає:

```text
POST {Core__BaseUrl}/api/v1/internal/authorization/events/{eventId}/chat
Authorization: Bearer <user access token>
X-Service-Token: <Core__ServiceToken>
```

Запит не має тіла. HTTP 200 повинен містити `{"allowed": true|false}`; HTTP 404 означає відмову. Інші помилки, некоректна відповідь або недоступність Core блокують дію. Локального fallback для перевірки прав немає.

## SignalR та чат

Hub: `/hubs/events`.

- `JoinEvent(eventId)` додає з'єднання до серверної групи `event:{eventId:N}` лише після підтвердження Core.
- `LeaveEvent(eventId)` видаляє поточне з'єднання з групи.
- `SendMessage(eventId, content, clientMessageId)` повторно перевіряє членство, обмежує повідомлення 4 KiB UTF-8 та 30 повідомленнями на користувача за рухому хвилину, зберігає його й надсилає подію `NewMessage`.
- `GET /hubs/events/{eventId}/messages?take=50&before=<UTC timestamp>` повертає історію після такої самої перевірки; цей шлях проходить через Compose gateway до Realtime, розмір сторінки — від 1 до 100.

Sender ID береться з перевіреного токена. Клієнт не може передати ID відправника або назву кімнати. Повтор `(eventId, senderId, clientMessageId)` повертає збережене повідомлення без повторної розсилки. Унікальний індекс PostgreSQL захищає від одночасних повторів, а Redis-ліміт атомарний і спільний для екземплярів сервісу.

Для кожного облікового запису Redis атомарно дозволяє не більше п'яти активних SignalR-з'єднань на всіх репліках. Ключ акаунта — HMAC від перевіреного user ID; сам ID не записується до Redis. Slot знімається під час `OnDisconnectedAsync`; після аварійного завершення процесу Redis прибирає його за строком `exp` короткоживучого Realtime JWT плюс 15 секунд. Нове з'єднання відхиляється, якщо Redis недоступний або токен не містить валідного строку дії. `CloseOnAuthenticationExpiration` закриває підключення після завершення токена.

## Обробка скасування подій через RabbitMQ

Core API атомарно зберігає `event.cancelled` та зміну статусу події в PostgreSQL. Publisher надсилає persistent повідомлення з publisher confirms і перевіркою маршрутизації; повторні спроби зберігають ID повідомлення. Realtime створює окрему обмежену чергу для кожного екземпляра, тому всі активні репліки отримують подію. Consumer видаляє локальні з'єднання скасованої події з SignalR-групи, а Redis backplane поширює зміни груп між екземплярами. Після початкової обробки й п'яти відкладених повторів повідомлення потрапляє у `poruch.realtime.dead-letter.v4`; DLQ обмежена 10 000 повідомленнями та сімома днями зберігання. Retry-черга є quorum queue з at-least-once dead lettering.

Повторна доставка безпечна: видалення підключення ідемпотентне. Retry-черга кожного екземпляра повертає повідомлення лише до його основної черги. `JoinEvent` блокується локальним сигналом скасування та актуальною перевіркою Core API; `SendMessage` повторно перевіряє членство. `membership.revoked` блокує join/send для цієї пари «подія + користувач» на час видалення всіх підключень користувача з кімнати. У разі недоступності RabbitMQ outbox зберігає подію для публікації пізніше. Між commit Core та обробкою outbox-події є асинхронне вікно відкликання; Core-перевірка лишається джерелом істини. Для аналізу вичерпаних повідомлень адміністратор перевіряє DLQ `poruch.realtime.dead-letter.v4`; старі повідомлення видаляються через сім днів, а черга обмежена 10 000 записами. Переповнені черги відхиляють нові повідомлення, а їхній відправник повторює публікацію. Самі повідомлення чату доставляються напряму через SignalR.

## Міграції та перевірки

EF Core migrations зберігаються в `src/Poruch.Realtime/Data/Migrations`; ідемпотентний SQL для застосування — `sql/migrations.sql`. Версія `dotnet-ef` закріплена в `dotnet-tools.json`.

```sh
dotnet test Poruch.Realtime.slnx
dotnet build Poruch.Realtime.slnx --configuration Release
```

CI запускає тимчасовий Redis лише для перевірок Realtime і передає `PORUCH_REDIS_TEST_CONNECTION` інтеграційному тесту Lua-ліміту. Локально тест пропускається, якщо змінну не задано; для перевірки на власному Redis задайте її перед `dotnet test`.

## Web Push

Для доставки уведомлений при закрытой странице задайте в окружении Realtime
`PUSH_SUBJECT` (например, mailto:admin@example.com), `PUSH_PUBLIC_KEY` и
`PUSH_PRIVATE_KEY`. Используйте пару VAPID P-256 в формате base64url без
дополнения. Приватный ключ храните в секрете окружения. В Compose переменные
передаются как `Push__Subject`, `Push__PublicKey`, `Push__PrivateKey`.

Без ключей история и SignalR работают, push отключён. В браузере нужен HTTPS
или localhost. Пользователь включает доставку в центре уведомлений. При выходе
из аккаунта подписка этого браузера удаляется. Для доставки используются
очередь в PostgreSQL, повторные попытки с увеличением интервала и удаление
истёкших подписок при ответе 404 или 410.
