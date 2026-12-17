# Поруч — вебклиент

React-приложение на Next.js, TypeScript и Tailwind CSS. Каталог запрашивает события из публичного Core API, карта рисует события только из полученного списка и загружает тайлы лишь для видимого окна.

## Запуск

```bash
cd apps/web
npm install
cp .env.example .env.local
npm run dev
```

Откройте `http://localhost:3000`. Если Core API ещё не запущен, интерфейс использует демонстрационные события и показывает заметное сообщение о режиме демо.

## Переменные окружения

| Переменная | Назначение |
|---|---|
| `NEXT_PUBLIC_API_BASE_URL` | Публичный адрес Core API с префиксом `/api/v1` |
| `DEV_GATEWAY_URL` | Адрес gateway для проксирования `/api` и `/hubs` в режиме `next dev`. Для локального Compose укажите его порт |
| `CORE_API_BASE_URL` | Внутренний адрес Core API для server-rendered страниц событий и sitemap. В Compose используется `http://core-api:8080/api/v1` |
| `SITE_URL` | Публичный origin сайта для canonical/Open Graph и адресов sitemap; в production задайте свой HTTPS-домен |
| `NEXT_PUBLIC_MAP_STYLE_URL` | URL стиля MapLibre |
| `NEXT_PUBLIC_MAP_BUILDINGS_SOURCE_URL` | Vector source для слоя зданий |
| `NEXT_PUBLIC_MAP_BUILDINGS_SOURCE_LAYER` | Имя source-layer с контурами зданий |

AI-сервис недоступен из браузера. Режим «Для меня» обращается только к `GET /api/v1/recommendations` в Core API.

Карта работает в 2D на общем масштабе и включает `fill-extrusion` зданий при zoom 15. У провайдера тайлов должны быть векторный источник зданий и слой, указанные в env. Встроены подписи OpenStreetMap и OpenFreeMap. Для публикации проверьте условия выбранного провайдера и настройте свой адрес API.

## Проверки

```bash
npm run lint
npm run typecheck
npm test
npm run build
```
