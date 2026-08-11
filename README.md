# Style — сайт и онлайн-запись

Подробный production-деплой на Vercel + Supabase: [docs/DEPLOY_VERCEL_SUPABASE.md](docs/DEPLOY_VERCEL_SUPABASE.md).

Полнофункциональный MVP для барбершопа Style (Актау): клиентская запись, настоящие API-маршруты, реляционная база данных и защищённая админ-панель.

## Запуск

```powershell
npm.cmd start
```

Откройте `http://localhost:3000`. Режим разработки с перезапуском: `npm.cmd run dev`.

Админ-панель находится по адресу `http://localhost:3000/admin`.

Демо-учётная запись: `admin` / `style2026`. Перед публикацией обязательно смените пароль владельца в таблице `admins`.

## Что реализовано

- Каталог услуг, мастера и публичные маршруты API.
- Настоящие свободные слоты из БД; один слот невозможно забронировать дважды.
- Создание клиента и записи в транзакционной реляционной модели.
- Журнал уведомлений: после записи создаётся задание SMS-напоминания. Подключение реального SMS/WhatsApp требует учётных данных выбранного провайдера.
- Вход администратора по сессии, сводная аналитика, записи, CRM клиентов, список услуг, расписание и CSV-экспорт.
- Миграция и начальные данные выполняются автоматически при первом запуске.
- Личный кабинет по подтверждённому SMS номеру: история, бонусы, персональные предложения и отмена визита.
- Недельный календарь администратора, закрытие слотов, портфолио мастеров, отпуска и записи о будущей предоплате.

Бонусы начисляются автоматически при переводе записи в статус `completed`: 1 балл за каждые 100 ₸ после скидки. Реальные Kaspi/карточные платежи требуют подключения платёжного провайдера и его ключей; модель `payment_intents` для этого уже подготовлена.

## Хранение данных

В разработке используется SQLite в `data/style.sqlite`: данные больше не находятся в JavaScript, HTML или `localStorage`. Это полноценная реляционная БД с отдельными таблицами `services`, `masters`, `schedule_slots`, `bookings`, `clients`, `reviews`, `promotions` и `notifications_log`.

Для продакшена следует заменить адаптер на managed PostgreSQL (Supabase/Neon/Railway) и хранить `DATABASE_URL` в переменной окружения. SQLite выбран здесь, чтобы проект запускался без установки пакетов и без облачных ключей.

## Важные ограничения до реального запуска

SMS/WhatsApp, онлайн-платежи, реальная карта 2ГИС, домен, SSL и размещение требуют внешних аккаунтов, API-ключей и разрешения на деплой — их нельзя безопасно создать автоматически. Контракт для уведомлений уже предусмотрен через `notifications_log`.

## Production configuration

Copy `.env.example` to `.env`. The repository includes `server/postgres-schema.sql`, a PostgreSQL migration command (`npm.cmd run migrate:postgres`) and `docker-compose.yml` with PostgreSQL 16.

Configure one SMS provider (`SMS_PROVIDER=smsc` with SMSC credentials, or `SMS_PROVIDER=mobizon` with `MOBIZON_API_KEY`). Set `WHATSAPP_API_URL` and `WHATSAPP_API_TOKEN` for your WhatsApp Business gateway. OTP is enabled in the booking flow; the code is shown only when the local `mock` provider is active.

For deployment: run `docker compose up --build -d`, then point your domain DNS to the server and enable SSL in the hosting control panel. Railway/Render/Neon environment variables are listed in `.env.example`.
