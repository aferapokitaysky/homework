# Поруч — платформа локальних подій

**Статус:** репозиторій містить частково реалізований MVP; заплановані можливості наведені в [пропозиції продукту](docs/product-proposal.md).

«Поруч» — соціальна платформа для пошуку подій поблизу, організації зустрічей і спілкування учасників.

Документація: [концепція](docs/product-proposal.md), [архітектура](docs/architecture.md), [модель безпеки](docs/security.md), [контракт API](docs/api.md), [модель даних](docs/data-model.md), [соціальні зв'язки](docs/social-relationships.md), [GitFlow і CI](docs/git-workflow.md).

## Поточна реалізація

- Core API підтримує реєстрацію/вхід, профілі та інтереси, підписки й дружбу, каталог і створення подій, збереження подій, заявки на участь, запрошення друзів, скарги та модерацію скарг.
- Вебклієнт надає каталог/карту, форми подій, збережені події, рекомендації, обліковий запис, керування запрошеннями й адміністративний список скарг.
- Realtime-сервіс надає чат подій та історію повідомлень. Для схвалення й відхилення заявок Core публікує доменні події через transactional outbox, а Realtime надсилає `ParticipationRequestDecision` підключеному адресату SignalR.
- Браузерний клієнт у `develop` слухає цю подію та показує toast адресату. Доставка працює лише в реальному часі: історії сповіщень для офлайн-користувачів немає. AI-сервіс ранжує кандидатів; Core має локальний fallback.
- Google OAuth доступний лише за конфігурації. Outbox також обробляє `event.cancelled`; інші події, зокрема `event.created`, `event.updated`, `membership.revoked` і `report.created`, ще не реалізовані.
- Стек: React/TypeScript/Tailwind/Next.js, ASP.NET Core, SignalR, Python/FastAPI, PostgreSQL/EF Core, RabbitMQ, Redis і Docker Compose.

## Робочий каталог

Проєкт локально прив'язаний до GitHub-репозиторію `aferapokitaysky/homework`. Сервіси запускаються через Docker Compose.

### Локальний запуск

1. Скопіюйте `.env.example` у `.env` і задайте унікальні випадкові значення для локальних паролів, токенів і `GARAGE_S3_ACCESS_KEY`/`GARAGE_S3_SECRET_KEY`. Не додавайте `.env` до Git.
2. Запустіть `docker compose up --build`.
3. Відкрийте `http://localhost:8080`.

Локальні аватари зберігаються у приватному Garage у Docker volumes. Garage не публікує порт назовні; API повертає зображення через авторизований маршрут. Локальна конфігурація одновузлова, без надлишковості.

Google OAuth вимкнений, доки не задано `GOOGLE_CLIENT_ID` і `GOOGLE_CLIENT_SECRET`. У Google Cloud додайте redirect URI `PUBLIC_ORIGIN/api/v1/auth/google/callback`; для локального запуску це `http://localhost:8080/api/v1/auth/google/callback`. Для production задайте HTTPS `PUBLIC_ORIGIN` і збережіть OAuth секрет у менеджері секретів.

Команди перевірки сервісів, налаштування OAuth і роботи з гілками описані в [архітектурі](docs/architecture.md), [безпеці](docs/security.md), [соціальних зв'язках](docs/social-relationships.md) та [GitFlow](docs/git-workflow.md).
