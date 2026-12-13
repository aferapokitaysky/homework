# Контракт API «Поруч»

**Статус:** початковий контракт для реалізації. Джерелом фактичної OpenAPI-схеми буде ASP.NET Core API.

## Загальні правила

- JSON, UTF-8, часові позначки — ISO 8601 у UTC.
- API має префікс `/api/v1`; Nginx маршрутизує його до Core API.
- Помилки мають стабільні поля `type`, `title`, `status`, `detail`, `traceId`; внутрішні stack trace не повертаються.
- Списки мають обмежений розмір сторінки та курсор/параметр сторінки.
- Для створення та повторюваних команд, де можливий retry клієнта, підтримується `Idempotency-Key`.
- Розташування для карти запитується за bounding box та фільтрами; API повертає не більше встановленого ліміту.

## REST маршрути Core API

| Метод і шлях | Призначення | Доступ |
|---|---|---|
| `POST /auth/register` | Реєстрація облікового запису | Публічний, із rate limit |
| `POST /auth/login` | Вхід | Публічний, із rate limit |
| `POST /auth/refresh` | Оновлення сесії | Refresh cookie |
| `POST /auth/logout` | Відкликання поточної сесії | Авторизований |
| `GET /me` | Профіль поточного користувача | Авторизований |
| `PATCH /me/profile` | Зміна профілю й інтересів | Авторизований |
| `GET /events` | Пошук подій за часом, категорією та viewport | Публічний лише для видимих полів |
| `POST /events` | Створення події | Авторизований |
| `GET /events/{eventId}` | Деталі події; точна адреса перевіряється окремо | З урахуванням приватності |
| `PATCH /events/{eventId}` | Зміна події | Організатор або адміністратор |
| `DELETE /events/{eventId}` | Скасування події | Організатор або адміністратор |
| `POST /events/{eventId}/participation-requests` | Запит на участь | Авторизований |
| `PATCH /participation-requests/{requestId}` | Схвалення або відхилення | Організатор події |
| `POST /events/{eventId}/invitations` | Запрошення користувача | Організатор |
| `POST /invitations/{invitationId}/accept` | Прийняття запрошення | Запрошений користувач |
| `POST /reports` | Скарга на подію або профіль | Авторизований, із rate limit |
| `GET /admin/reports` | Черга скарг | Модератор або адміністратор |
| `PATCH /admin/reports/{reportId}` | Рішення за скаргою | Модератор або адміністратор |
| `GET /recommendations` | Відібрані рекомендації | Авторизований |
| `POST /internal/authorization/events/{eventId}/chat` | Перевірка доступу Realtime-сервісу | Лише внутрішня мережа та service identity |

AI-сервіс надає внутрішній `POST /internal/v1/recommendations/rank`. Core API надсилає інтереси та не більше 50 уже перевірених кандидатів з коротким публічним описом і відстанню, округленою до 0,5 км. Запит автентифікується заголовком `X-Service-Token`. JSON використовує camelCase: відповідь містить впорядкований `rankedEvents` зі значеннями `eventId`, оцінкою `score` від 0 до 1 і коротким `reason`, а також джерело `gemini` або `rules`. Core API повторно перевіряє доступність кожної події; клієнт напряму цей маршрут не викликає.

## SignalR

Hub доступний за `/hubs/events`. Початкові методи клієнта:

- `JoinEvent(eventId)` — сервер перевіряє активне членство через Core і лише після `allowed: true` додає з'єднання до серверної групи.
- `LeaveEvent(eventId)` — сервер прибирає з'єднання з групи.
- `SendMessage(eventId, content, clientMessageId)` — сервер повторно перевіряє членство через Core, обмежує розмір 4 KiB UTF-8 і частоту 30 повідомлень на хвилину, зберігає повідомлення та розсилає лише новий результат. Користувач береться з перевіреного токена, кімната формується сервером з event ID.

Події сервера: `NewMessage`, `NotificationReceived`, `EventUpdated`, `ParticipationRequestUpdated`. Історія чату доступна через `GET /hubs/events/{eventId}/messages` після такої самої перевірки членства; цей шлях проходить через поточний gateway до Realtime. Core membership викликається через `POST /api/v1/internal/authorization/events/{eventId}/chat` з bearer користувача та `X-Service-Token`, без тіла запиту. HTTP 404 означає відмову; інші помилки або некоректна відповідь блокують доступ. Повтор `(eventId, senderId, clientMessageId)` повертає початкове повідомлення без повторної розсилки. Назви груп не приймаються від клієнта.

## RabbitMQ: планований контракт

RabbitMQ налаштований в інфраструктурі Compose. Realtime чат наразі не підписаний на чергу і доставляє повідомлення безпосередньо через SignalR. Нижченаведені типи — пропозиція майбутнього контракту, а не підтверджена інтеграція. Подія має містити `eventId`, `eventType`, `schemaVersion`, `occurredAt`, `correlationId` і мінімальний payload. Не передавати access token, точну адресу, текст повідомлення чи персональні поля, якщо одержувачу вони не потрібні.

Початкові типи: `event.created`, `event.updated`, `event.cancelled`, `membership.approved`, `membership.revoked`, `report.created`. Повторна доставка очікувана; consumer записує `eventId` у таблицю оброблених повідомлень у межах транзакції.
