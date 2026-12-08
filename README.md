# CompFlip

Инфраструктурный фундамент публичного RU/EN портала для сравнения оборудования проверен локально на Mac ARM64; подробности и ограничения в [ROADMAP](docs/ROADMAP.md). Реальных характеристик и FPS здесь нет. Production-конфигурация подготовлена как шаблон и не проверена как production-релиз.

## Локальный запуск

Требуются Node.js 24, pnpm 11.25.0 и запущенный Docker Desktop с Compose. На Mac убедитесь, что `docker` и `docker-credential-desktop` доступны в PATH; после установки Docker Desktop может понадобиться открыть новый терминал.

```sh
cp -n .env.example .env
chmod 600 .env
pnpm install
pnpm typecheck
pnpm lint
pnpm test
pnpm build
docker compose -f docker-compose.dev.yml up --build -d
docker compose -f docker-compose.dev.yml exec -T catalog pnpm --filter @compflip/catalog-service db:migrate
docker compose -f docker-compose.dev.yml exec -T benchmark pnpm --filter @compflip/benchmark-service db:migrate
sh infrastructure/scripts/check-databases.sh
bash infrastructure/scripts/test-catalog-integration.sh
docker compose -f docker-compose.dev.yml ps
```

На новом Garage требуется одноразовая настройка узла, бакета и ключа по [инструкции worker](workers/import-worker/README.md); после сохранения ключа в `.env` пересоздайте worker командой `docker compose -f docker-compose.dev.yml up -d worker`. До настройки `/ready` worker честно возвращает 503. Не публикуйте ключи. Имена и пароли в `.env.example` допустимы только локально.

Интеграционный тест каталога создаёт временный контейнер PostgreSQL и удаляет его после завершения; существующая база проекта не используется. При обычном `pnpm test` этот тест пропускается, если не задана переменная тестовой базы.

Страницы: <http://localhost:3000/ru> и <http://localhost:3000/en>. Остановка: `docker compose -f docker-compose.dev.yml down`. Тома сохраняются. Инициализация PostgreSQL действует только на новых томах; уже существующие данные и права не заменяются. Dev Compose не подходит для production.

С главной доступны каталоги GPU и CPU; они получают опубликованные модели из внутреннего catalog-service. Новая база изначально пуста. Для небольшой вручную проверенной подборки выполните после миграций:

```sh
docker compose -f docker-compose.dev.yml exec -T postgres sh -c 'PGPASSWORD="$CATALOG_DB_PASSWORD" psql -h 127.0.0.1 -U catalog_service -d catalog -v ON_ERROR_STOP=1' < services/catalog-service/curation/2026-12-08-initial-models.sql
```

Подборка содержит только названия, производителей и ссылки на проверенные страницы; характеристики и таблицы сравнения ещё не реализованы. Повторный запуск пропускает существующие модели без изменения их данных и статусов. Он не запускается автоматически и предназначен для локальной базы разработки.

Документы: [архитектура](docs/ARCHITECTURE.md), [развёртывание](docs/DEPLOYMENT.md), [оставшиеся задачи](docs/ROADMAP.md).
