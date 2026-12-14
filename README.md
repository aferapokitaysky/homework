# Поруч — платформа локальних подій

**Статус:** репозиторій містить частково реалізований MVP; заплановані можливості наведені в [пропозиції продукту](docs/product-proposal.md).

«Поруч» — соціальна платформа для пошуку подій поблизу, організації зустрічей і спілкування учасників.

Документація: [концепція](docs/product-proposal.md), [архітектура](docs/architecture.md), [модель безпеки](docs/security.md), [контракт API](docs/api.md), [модель даних](docs/data-model.md), [соціальні зв'язки](docs/social-relationships.md), [GitFlow і CI](docs/git-workflow.md).

## Поточна реалізація

- Core API підтримує реєстрацію/вхід, профіль та інтереси, каталог і створення подій, збереження подій, заявки на участь, скарги й модерацію скарг.
- Вебклієнт надає каталог/карту, форми подій, збережені події, рекомендації, обліковий запис і адміністративний список скарг.
- Realtime-сервіс надає чат подій та історію повідомлень. AI-сервіс ранжує кандидатів; Core має локальний fallback.
- Google OAuth доступний лише за конфігурації. Запрошення та більшість доменних подій RabbitMQ ще не реалізовані; outbox використовується для `event.cancelled`.
- Стек: React/TypeScript/Tailwind/Next.js, ASP.NET Core, SignalR, Python/FastAPI, PostgreSQL/EF Core, RabbitMQ, Redis і Docker Compose.

## Робочий каталог

Проєкт локально прив'язаний до GitHub-репозиторію `aferapokitaysky/homework`. Сервіси запускаються через Docker Compose.

### Локальний запуск

1. Скопіюйте `.env.example` у `.env` і змініть локальні паролі та токени.
2. Запустіть `docker compose up --build`.
3. Відкрийте `http://localhost:8080`.

Google OAuth вимкнений, доки не задано `GOOGLE_CLIENT_ID` і `GOOGLE_CLIENT_SECRET`. У Google Cloud додайте redirect URI `PUBLIC_ORIGIN/api/v1/auth/google/callback`; для локального запуску це `http://localhost:8080/api/v1/auth/google/callback`. Для production задайте HTTPS `PUBLIC_ORIGIN` і збережіть OAuth секрет у менеджері секретів.

Команди перевірки сервісів, налаштування OAuth і роботи з гілками описані в [архітектурі](docs/architecture.md), [безпеці](docs/security.md), [соціальних зв'язках](docs/social-relationships.md) та [GitFlow](docs/git-workflow.md).
