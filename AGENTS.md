# AGENTS.md — Budget

Краткая справка для быстрого погружения в проект.

## Что это
Многопользовательское веб‑приложение для учета доходов и расходов. Состоит из Go‑бэкенда (gRPC API) и веб‑клиента на Next.js. Поддерживает роли, организации (multi‑tenant), импорт/экспорт CSV, отчеты и i18n (RU/EN).

## Как работает (в двух словах)
- Веб‑клиент общается с бэкендом по gRPC‑Web через прокси (см. README: Envoy).
- Бэкенд (budgetd) реализует доменную логику и хранит данные в PostgreSQL.
- Протокол и модели описаны в `proto/`, код генерируется в `gen/` и `web/proto/`.
- Миграции базы — в `migrations/`.

## Из чего состоит
- `cmd/budgetd/` — точка входа бэкенда.
- `internal/`
  - `domain/` — доменные сущности.
  - `usecase/` — прикладные сервисы.
  - `adapter/` — инфраструктурные адаптеры (Postgres, Redis, gRPC, auth).
  - `pkg/` — общие утилиты.
- `web/` — фронтенд на Next.js (App Router), UI, i18n, gRPC‑клиенты.
- `proto/` — protobuf схемы API.
- `gen/` — сгенерированный Go‑код из protobuf.
- `migrations/` — миграции БД.
- `docker-compose*.yml`, `scripts/`, `Makefile` — локальный запуск/CI/деплой.

## Быстрый старт (по README)
- `make up` — поднять окружение.
- `make logs` — логи.
- Сервисы: фронтенд `http://localhost:3030`, gRPC `localhost:8080`.

## Полезные файлы
- `README.md`, `README_EN.md` — основная документация.
- `env.example` — переменные окружения.
- `docs/GOOGLE_AUTH_SETUP.md` — настройка Google auth (GCP, `.env`, k3s, секреты) и восстановление веб-сессии.
- `IMPLEMENTATION_PLAN.md`, `FRONTEND_IMPLEMENTATION_PLAN.md` — планы/идеи.
- `web/README.md` — детали по фронтенду.
- `doc/agent-guides/create-transaction-api-flow.md` — подробный флоу создания транзакции через API.

## Контекст для быстрого входа
- Публичная главная, обзор на двух языках, первые шаги, стартовые категории и привязка Telegram по одноразовой ссылке из личного чата описаны в [docs/tasks/public-welcome.md](docs/tasks/public-welcome.md). Порядок обновления — backend, веб, budget-bot.
- [Обратная связь](docs/tasks/feedback.md) доступна из меню и подвала публичной главной. Капчу проверяет budget-bot, получателя задаёт `TELEGRAM_FEEDBACK_CHAT_ID`. Для этой функции сначала обновите бота, затем веб.
- Основной домен: транзакции, категории, отчеты, организации (tenant), накопления (`AssetService`).
- План регулярных платежей и переменной квартплаты: `docs/tasks/recurring-payments-plan.md`. Веб, главная и Telegram используют подтверждение через новый или существующий расход. В budget-bot команда `/payments` показывает платежи на сегодня, `/payments on 9` включает личные напоминания в день события. Проверки и выпуск — `docs/tasks/recurring-payments-release.md`.
- Накопления: `docs/tasks/savings-accounts-plan.md`; правила миграции, проверок и отката — `docs/tasks/savings-accounts-release.md`. `/assets` показывает наличные, банковские счета, вклады, общую оценку инвестиций и имущество (`docs/tasks/property-assets.md`). Имущество хранит ручную неотрицательную оценку в одной валюте, без денежных движений; архивировать можно с ненулевой стоимостью.
- Полные и частичные возвраты покупок из журнала расходов, их влияние на счёт и отчёт — `docs/tasks/purchase-refunds.md`.
- Разделение чека в журнале и в Telegram сохраняет одно списание. Пользователь указывает сумму второй категории, остаток относится к исходной. Расчёт отчётов и возвратов описан в `docs/tasks/purchase-refunds.md`.
- Сбои инвестиционных источников, пороги уведомлений и состояния котировок описаны в `deploy/investments/README.md`. Корневой сертификат для MOEX и Т-Инвестиций хранится в `internal/adapter/russianpki/`.
- Компактный обзор инвестиций, графики роста и переиспользование дневных оценок: `docs/investments-portfolio-ui.md`; карточки бумаг и расчётные доходности облигаций: `docs/investments-instrument-cards.md`.
- Единая валюта отображения бюджета (RUB/USD/EUR), исторические суммы и валютный ввод Telegram: `docs/tasks/budget-multicurrency.md`. Выбор в шапке не меняет валюту ввода или сохранённые операции.
- Личные счета по умолчанию для каждой валюты в вебе и Telegram, API и проверки — `docs/tasks/default-transaction-accounts.md`. В боте настройки открывает `/accounts`.
- Автоматические курсы ЦБ и пересчёт накоплений: `docs/tasks/automated-fx.md`. `cmd/fximport` загружает историю с 01.01.2025; backend обновляет курсы ежедневно, если `FX_IMPORT_ENABLED` не равен `false`. Источник `cbr`, исходные пары к RUB, обратные и кросс-пары вычисляются при чтении. На одинаковую дату ручной курс приоритетнее.
- Инвестиции: простой трекер в стиле Snowball. `/investments` показывает портфель, сделки и выплаты; `/investments/import` — CSV, выбор счёта, предпросмотр и импорт; `/investments/accounts` — реквизиты счетов; `/investments/calendar` — объявленные и прогнозные события на 12 месяцев, связь с полученными выплатами и сравнение поступлений по годам. Календарь не создаёт операции по наступлению даты; для прогноза применяется текущий FX. Покупки/продажи не требуют пополнений и снятий. Налоговый учёт не входит в пользовательский сценарий; дивиденды и купоны учитываются как переданные суммы выплат. Старые расширенные экраны удалены. Выбор нескольких счетов применяется к обзору, истории, инструментам и календарю; личные сохранённые наборы содержат только ссылки на счета. FIFO и точная арифметика остаются внутренними расчётами. Новые API-счета — трекеры; счета со старыми денежными связями с бюджетом сохраняют свой контракт. Личные данные и материалы `docs/tasks/investments/` исключены из Git; сохранение инвестиционного легаси не должно усложнять продукт.
- Остаток = последняя сверка + движения строго после неё. Операции и все движения записываются атомарно; старые операции остаются без счёта.
- Миграция `0010_assets` встроена в backend и применяется при старте. После появления связанных операций нельзя откатывать backend на версию без поддержки движений при разрешённых записях.
- Аутентификация: JWT/refresh‑токены, Argon2id + вход/регистрация через Google ID token (`AuthService.GoogleAuth`).
- Интеграции: gRPC, PostgreSQL, мониторинг (Prometheus/Grafana), OpenTelemetry.

## OAuth Google (web)
- Основной адрес — `https://budget.positroid.tech`. В production-сборке веба API использует `/grpc` на текущем домене. Ссылки Telegram задаёт `OAUTH_WEB_BASE_URL` в budget и budget-bot. См. [смену домена](docs/GOOGLE_AUTH_SETUP.md#смена-домена).
- Web логин/регистрация используют Google Identity Services и передают `id_token` в `AuthService.GoogleAuth`.
- Backend валидирует токен через Google `tokeninfo` endpoint и `GOOGLE_CLIENT_ID` (audience check).
- Пользователь ищется по email; если не найден, создается аккаунт + дефолтный tenant.
- Поле tenant/company в регистрации опционально: пустое значение приводит к стандартному имени tenant (`My Budget` в репозитории).

### Обязательные env для Google web auth
- Backend: `GOOGLE_CLIENT_ID`
- Frontend: `NEXT_PUBLIC_GOOGLE_CLIENT_ID`

### Kubernetes (budget app)
- `devops-time-host/apps/budget/base/configmap.yaml` содержит:
  - `GOOGLE_CLIENT_ID`
  - `NEXT_PUBLIC_GOOGLE_CLIENT_ID`
- `devops-time-host/apps/budget/base/app-deployment.yaml` прокидывает `GOOGLE_CLIENT_ID` в `budget-app`.
- `devops-time-host/apps/budget/base/web-deployment.yaml` прокидывает `NEXT_PUBLIC_GOOGLE_CLIENT_ID` в `budget-web`.
