# OAuth2 Flow для Telegram бота - Реализация

## Обзор

Бот выдаёт одноразовую ссылку в личном чате. Подключение подтверждается на сайте Budget. Сайт и бот обмениваются кодом через API без участия пользователя.

## Архитектура

### Компоненты

1. **Backend API (Go/gRPC)**
   - OAuth2 сервис с методами генерации ссылок, верификации кодов и управления сессиями
   - Redis для кэширования временных токенов и rate limiting
   - PostgreSQL для хранения сессий и логов безопасности

2. **Веб-интерфейс (Next.js)**
   - Страница подтверждения со входом через Google
   - Авторизованный gRPC-Web клиент OAuthService
   - Адаптивный дизайн для мобильных устройств

3. **Telegram Bot**
   - Управление состояниями авторизации
   - Генерация ссылок и обработка кодов подтверждения

## Безопасность

### Основные принципы

- **Защита данных**: Пароль Google не передаётся через Telegram
- **Временные токены**: Короткий срок жизни (5 минут) для авторизации
- **Одноразовые коды**: 6-значные коды подтверждения
- **Rate limiting**: Ограничение попыток авторизации
- **Логирование**: Полный аудит всех операций

### Защита от атак

- CSRF защита на веб-формах
- XSS защита в веб-интерфейсе
- SQL инъекции - параметризованные запросы
- Брутфорс атаки - ограничение попыток входа
- Автоматическая блокировка при подозрительной активности

## Установка и настройка

### 1. Зависимости

Добавьте в `go.mod`:
```go
github.com/redis/go-redis/v9 v9.5.1
```

### 2. Переменные окружения

```bash
# Redis
REDIS_URL=redis://localhost:6379

# OAuth2 конфигурация
OAUTH_AUTH_TOKEN_TTL=5m
OAUTH_SESSION_TTL=24h
OAUTH_VERIFICATION_CODE_TTL=10m
OAUTH_MAX_ATTEMPTS_PER_HOUR=10
OAUTH_MAX_ATTEMPTS_PER_10MIN=3
OAUTH_WEB_BASE_URL=http://localhost:3030
```

### 3. База данных

Запустите миграции:
```bash
migrate -path migrations -database "postgres://..." up
```

### 4. Redis

Установите и запустите Redis:
```bash
# Ubuntu/Debian
sudo apt install redis-server

# macOS
brew install redis

# Запуск
redis-server
```

## Подключение Telegram

1. В личном чате `/start` для нового пользователя, `/login` и `/register` создают ссылку вида `/oauth/auth?lang=ru#<ключ>`. Бот сохраняет случайный ключ из 32 байт вместе с ID и именем отправителя на пять минут. Фрагмент не входит в HTTP-запрос страницы. Новая ссылка, `/cancel`, `/logout` или перезапуск бота отменяют предыдущую.
2. Страница передаёт ключ в `POST /api/telegram/link`. Сервер Next.js вызывает `POST /internal/telegram/link` на внутреннем адресе бота. В ответ приходят ID и имя Telegram из личного чата. Чтение не создаёт сессию.
3. Пользователь видит получателя. В открытой сессии требуется «Подключить», поскольку ссылку может переслать посторонний. Можно сменить аккаунт. Если сессии нет, вход через Google на этой странице завершает подключение.
4. Веб получает адрес текущего пользователя через `GetMe`, запрашивает временный токен через `GenerateAuthLink` для ID получателя и вызывает `GetVerificationCode` с JWT. Backend сопоставляет владельца с пользователем по email. В Redis подтверждение привязано к пользователю и токену. Действует более ранний из сроков жизни токена и кода.
5. Веб передаёт ключ, временный токен и код в тот же POST. Бот однократно расходует ключ, берёт ID из исходного сообщения и вызывает `VerifyAuthCode`. Backend проверяет Telegram ID и атомарно расходует подтверждение. Токены браузерной сессии в бот не передаются.
6. Бот сохраняет отдельную сессию в SQLite, выбирает бюджет по умолчанию или первое доступное членство и отправляет меню. Повторный запрос с тем же ключом получает HTTP 410.

Прежние HTTP-обработчики `/api/oauth/*` удалены. [Настройка адресов, порядок обновления и проверки](../docs/tasks/public-welcome.md).

## API Endpoints

### gRPC API

```protobuf
service OAuthService {
  // Генерация ссылки авторизации
  rpc GenerateAuthLink(GenerateAuthLinkRequest) returns (GenerateAuthLinkResponse);
  
  // Подтверждение веб-пользователем с действующей сессией
  rpc GetVerificationCode(GetVerificationCodeRequest) returns (GetVerificationCodeResponse);

  // Верификация кода подтверждения
  rpc VerifyAuthCode(VerifyAuthCodeRequest) returns (VerifyAuthCodeResponse);
  
  // Отмена авторизации
  rpc CancelAuth(CancelAuthRequest) returns (CancelAuthResponse);
  
  // Получение статуса авторизации
  rpc GetAuthStatus(GetAuthStatusRequest) returns (GetAuthStatusResponse);
  
  // Управление сессиями
  rpc GetTelegramSession(GetTelegramSessionRequest) returns (GetTelegramSessionResponse);
  rpc RevokeTelegramSession(RevokeTelegramSessionRequest) returns (RevokeTelegramSessionResponse);
  rpc ListTelegramSessions(ListTelegramSessionsRequest) returns (ListTelegramSessionsResponse);
  
  // Логи безопасности
  rpc GetAuthLogs(GetAuthLogsRequest) returns (GetAuthLogsResponse);
}
```

## Мониторинг и безопасность

### Логирование

Все операции логируются с информацией:
- IP адрес
- User-Agent
- Email пользователя
- Telegram User ID
- Действие (generate_link, verify_code, cancel, revoke_session)
- Статус (success, failed, expired)
- Время выполнения

### Rate Limiting

- Максимум 3 попытки генерации ссылки за 10 минут
- Максимум 10 попыток верификации кода в час
- Автоматическая блокировка при превышении лимитов

### Очистка данных

- Автоматическое удаление истекших токенов
- Очистка старых сессий
- Удаление устаревших записей rate limiting

## Тестирование

### Unit тесты

```bash
go test ./internal/usecase/oauth/...
go test ./internal/adapter/postgres/...
go test ./internal/adapter/redis/...
```

### Интеграционные тесты

```bash
go test ./internal/adapter/grpc/...
```

### E2E тесты

```bash
# Тестирование веб-интерфейса
npm run test:e2e
```

## Развертывание

### Docker Compose

```yaml
version: '3.8'
services:
  app:
    build: .
    environment:
      - REDIS_URL=redis://redis:6379
      - OAUTH_WEB_BASE_URL=https://your-domain.com
    depends_on:
      - postgres
      - redis

  postgres:
    image: postgres:15
    environment:
      - POSTGRES_DB=budget
      - POSTGRES_USER=budget
      - POSTGRES_PASSWORD=password

  redis:
    image: redis:7-alpine
```

### Production

1. Настройте SSL/TLS для веб-интерфейса
2. Используйте внешний Redis (например, AWS ElastiCache)
3. Настройте мониторинг и алерты
4. Регулярно обновляйте зависимости
5. Настройте резервное копирование данных

## Устранение неполадок

### Частые проблемы

1. **Токен истек**: Увеличьте `OAUTH_AUTH_TOKEN_TTL`
2. **Rate limit exceeded**: Проверьте настройки лимитов
3. **Redis недоступен**: Проверьте подключение к Redis
4. **Ошибки верификации**: Проверьте логи безопасности

### Логи

```bash
# Просмотр логов приложения
docker logs budget-app

# Просмотр логов Redis
docker logs budget-redis

# Просмотр логов PostgreSQL
docker logs budget-postgres
```

## Дальнейшее развитие

### Планируемые улучшения

1. **Magic Link**: Авторизация через email без пароля
2. **2FA**: Двухфакторная аутентификация
3. **SSO**: Интеграция с внешними провайдерами
4. **Аналитика**: Детальная статистика использования
5. **Уведомления**: Push-уведомления о новых сессиях

### API версионирование

- Поддержка нескольких версий API
- Обратная совместимость
- Миграция данных между версиями

## Поддержка

При возникновении проблем:

1. Проверьте логи приложения
2. Убедитесь в корректности конфигурации
3. Проверьте доступность зависимостей (Redis, PostgreSQL)
4. Обратитесь к документации по API
5. Создайте issue в репозитории проекта
