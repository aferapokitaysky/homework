# Поруч — платформа локальних подій

**Статус:** MVP розробляється окремими feature-гілками.

«Поруч» — соціальна платформа для пошуку подій поблизу, організації зустрічей і спілкування учасників.

Документація: [концепція](docs/product-proposal.md), [архітектура](docs/architecture.md), [модель безпеки](docs/security.md), [контракт API](docs/api.md), [модель даних](docs/data-model.md), [GitFlow і CI](docs/git-workflow.md).

## Коротко про пропозицію

- Карта й каталог публічних і приватних подій.
- Пошук за категоріями, датою, інтересами та відстанню.
- Запити на участь, запрошення, профілі та підписки.
- Чат учасників і сповіщення в реальному часі.
- Персональні рекомендації з поясненням; AI не виконує модераційних санкцій.
- Адміністративна черга скарг та аудит ручних рішень.
- React/TypeScript/Tailwind, ASP.NET Core, SignalR, окремий Python/FastAPI AI-сервіс, PostgreSQL/EF Core, RabbitMQ, Redis і Docker Compose.

## Робочий каталог

Проєкт локально прив'язаний до GitHub-репозиторію `aferapokitaysky/homework`. Сервіси запускаються через Docker Compose.

### Локальний запуск

1. Скопіюйте `.env.example` у `.env` і змініть локальні паролі та токени.
2. Запустіть `docker compose up --build`.
3. Відкрийте `http://localhost:8080`.

Google OAuth вимкнений, доки не задано `GOOGLE_CLIENT_ID` і `GOOGLE_CLIENT_SECRET`. У Google Cloud додайте redirect URI `PUBLIC_ORIGIN/api/v1/auth/google/callback`; для локального запуску це `http://localhost:8080/api/v1/auth/google/callback`. Для production задайте HTTPS `PUBLIC_ORIGIN` і збережіть OAuth секрет у менеджері секретів.

Команди перевірки сервісів, налаштування OAuth і роботи з гілками описані в [архітектурі](docs/architecture.md), [безпеці](docs/security.md), [соціальних зв'язках](docs/social-relationships.md) та [GitFlow](docs/git-workflow.md).
