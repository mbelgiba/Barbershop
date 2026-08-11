# Деплой Style: Vercel + Supabase

Эта схема бесплатна для первого запуска: Vercel размещает сайт и API-функции, Supabase хранит PostgreSQL-данные. Upstash пока не обязателен: SMS-коды уже хранятся в PostgreSQL. Его стоит добавить позднее для rate limit и очереди напоминаний.

## 1. Подготовьте GitHub

1. Создайте пустой репозиторий на GitHub.
2. Загрузите в него всю папку `BARBERSHOP`, кроме `.env`, `data/style.sqlite` и `node_modules`.
3. Проверьте, что в репозитории есть `api/[...path].js`, `vercel.json`, `server/postgres-schema.sql` и `package.json`.

## 2. Создайте базу Supabase

1. Откройте [Supabase](https://supabase.com/dashboard) и создайте проект на Free plan.
2. Сохраните пароль базы данных в менеджере паролей.
3. Откройте **SQL Editor → New query**.
4. Скопируйте туда весь файл `server/postgres-schema.sql` и нажмите **Run**.
5. Создайте второй запрос, скопируйте весь файл `server/supabase-seed.sql` и нажмите **Run**. Он добавит услуги, мастеров, акцию и слоты; без него каталог на сайте будет пустым.
6. В **Connect** выберите **Transaction pooler**. Для Vercel нужна строка на порту `6543`, потому что серверные функции создают короткие подключения.
7. Скопируйте эту строку — это значение `DATABASE_URL`.

Не публикуйте строку подключения, пароль базы, `JWT_SECRET` или ключи SMS в GitHub, браузере и скриншотах.

## 3. Настройте переменные Vercel

1. Откройте [Vercel](https://vercel.com/new) → **Import Git Repository**.
2. Выберите репозиторий Style.
3. В разделе **Environment Variables** добавьте переменные для Production, Preview и Development:

| Имя | Значение |
| --- | --- |
| `DATABASE_URL` | Transaction pooler URL из Supabase (порт 6543) |
| `ADMIN_LOGIN` | например, `admin` |
| `ADMIN_PASSWORD` | новый длинный пароль владельца |
| `JWT_SECRET` | случайная строка не менее 32 символов |
| `SMS_PROVIDER` | сначала `mock`, затем `smsc` или `mobizon` |
| `SMSC_LOGIN`, `SMSC_PASSWORD` | только для SMSC |
| `MOBIZON_API_KEY` | только для Mobizon |
| `WHATSAPP_API_URL`, `WHATSAPP_API_TOKEN` | когда появится WhatsApp Business-провайдер |

Для создания секрета можно в PowerShell выполнить:

```powershell
[guid]::NewGuid().ToString() + [guid]::NewGuid().ToString()
```

4. Нажмите **Deploy**. Vercel сам установит зависимости через `npm install`, раздаст `index.html` как сайт и `api/[...path].js` как serverless API.
5. После первого деплоя откройте `https://ваш-проект.vercel.app` и `https://ваш-проект.vercel.app/admin`.

## 4. Первый запуск и проверка

1. Откройте `/admin` и войдите значениями `ADMIN_LOGIN`/`ADMIN_PASSWORD` из Vercel.
2. В админке добавьте мастера, услугу или акцию. Они должны появиться в **Supabase → Table Editor**.
3. На главной сделайте тестовую запись.
4. Пока `SMS_PROVIDER=mock`, форма покажет тестовый код. В production-режиме код никогда не отображается в интерфейсе.
5. В Vercel откройте **Deployments → Functions → Logs**, если API возвращает ошибку.

## 5. Подключение настоящих SMS

### SMSC

Создайте аккаунт SMSC.kz, пополните баланс, затем в Vercel замените `SMS_PROVIDER` на `smsc` и добавьте `SMSC_LOGIN`, `SMSC_PASSWORD`. После сохранения переменных нажмите **Redeploy**.

### Mobizon

Создайте API key в Mobizon, задайте `SMS_PROVIDER=mobizon` и `MOBIZON_API_KEY`, затем выполните Redeploy.

Для WhatsApp нужен отдельный Business API-провайдер. Его webhook и токен передаются как `WHATSAPP_API_URL` и `WHATSAPP_API_TOKEN`.

## 6. Как работать с Vercel

- Каждый `git push` в основную ветку создаёт новый production deploy.
- Pull request создаёт отдельный Preview deploy. Не используйте production‑записи клиентов для проверки preview.
- **Deployments**: история версий, логи, мгновенный rollback.
- **Settings → Environment Variables**: секреты. После изменения секрета всегда запускайте Redeploy.
- **Domains**: добавьте свой `.kz` домен, затем внесите DNS-записи, которые покажет Vercel. SSL будет выпущен автоматически.
- **Analytics**: в проекте Vercel включите Web Analytics. Это не требует добавления счётчика в HTML.

## 7. Обслуживание базы

- Управляйте услугами, клиентами и записями через сайт; смотреть таблицы и выполнять резервные SQL-запросы можно в Supabase Table Editor/SQL Editor.
- Не удаляйте таблицы `bookings`, `clients`, `schedule_slots` и `phone_verifications`.
- Экспорт CSV из админки сохраняйте еженедельно. На бесплатном плане Supabase нет автоматических резервных копий уровня production.
- Если проект Supabase простаивал и был приостановлен, откройте его Dashboard и восстановите работу перед тем, как принимать записи.

## Важно

Файл `server/server.js` и SQLite нужны только для локальной разработки. Vercel использует `api/[...path].js` и `DATABASE_URL` Supabase; SQLite на Vercel не используется.
