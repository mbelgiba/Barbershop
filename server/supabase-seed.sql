-- Выполнить один раз в Supabase → SQL Editor после postgres-schema.sql.
-- Скрипт не дублирует базовые данные при повторном запуске.

CREATE TABLE IF NOT EXISTS booking_services (booking_id BIGINT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE, service_id BIGINT NOT NULL REFERENCES services(id), PRIMARY KEY (booking_id, service_id));

INSERT INTO services (name, category, description, price, duration_min)
SELECT 'Мужская стрижка', 'Стрижки', 'Форма, характер, точность', 1000, 45
WHERE NOT EXISTS (SELECT 1 FROM services WHERE name = 'Мужская стрижка');
INSERT INTO services (name, category, description, price, duration_min)
SELECT 'Женская стрижка', 'Стрижки', 'Стрижка с заботой о волосах', 1500, 60
WHERE NOT EXISTS (SELECT 1 FROM services WHERE name = 'Женская стрижка');
INSERT INTO services (name, category, description, price, duration_min)
SELECT 'Борода и усы', 'Борода', 'Оформление и моделирование', 1200, 30
WHERE NOT EXISTS (SELECT 1 FROM services WHERE name = 'Борода и усы');
INSERT INTO services (name, category, description, price, duration_min)
SELECT 'Укладка', 'Укладки', 'На каждый день и особый вечер', 1800, 45
WHERE NOT EXISTS (SELECT 1 FROM services WHERE name = 'Укладка');
INSERT INTO services (name, category, description, price, duration_min)
SELECT 'Окрашивание', 'Окрашивание', 'Тон, который идёт именно вам', 4500, 120
WHERE NOT EXISTS (SELECT 1 FROM services WHERE name = 'Окрашивание');
INSERT INTO services (name, category, description, price, duration_min)
SELECT 'Массаж головы', 'Массаж', 'Расслабление и уход', 1500, 25
WHERE NOT EXISTS (SELECT 1 FROM services WHERE name = 'Массаж головы');

INSERT INTO masters (name, photo, specialization, bio, rating)
SELECT 'Арсен Ахметов', 'https://images.unsplash.com/photo-1567894340315-735d7c361db0?auto=format&fit=crop&w=900&q=85', 'Барбер · мужские стрижки', 'Чёткие формы и безупречный фейд', 4.9
WHERE NOT EXISTS (SELECT 1 FROM masters WHERE name = 'Арсен Ахметов');
INSERT INTO masters (name, photo, specialization, bio, rating)
SELECT 'Алина Мусаева', 'https://images.unsplash.com/photo-1583195763986-0231686dcd43?auto=format&fit=crop&w=900&q=85', 'Стилист · женские стрижки', 'Лёгкие формы, которые идут именно вам', 5.0
WHERE NOT EXISTS (SELECT 1 FROM masters WHERE name = 'Алина Мусаева');
INSERT INTO masters (name, photo, specialization, bio, rating)
SELECT 'Данияр Ким', 'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?auto=format&fit=crop&w=900&q=85', 'Барбер · борода и фейд', 'Точность, детали и классическая школа', 4.8
WHERE NOT EXISTS (SELECT 1 FROM masters WHERE name = 'Данияр Ким');

INSERT INTO master_services (master_id, service_id)
SELECT m.id, s.id FROM masters m CROSS JOIN services s
ON CONFLICT (master_id, service_id) DO NOTHING;

INSERT INTO promotions (title, description, discount_percent, promo_code, valid_from, valid_to)
SELECT 'Первая стрижка —10%', 'Скажите код при записи и получите скидку.', 10, 'STYLE10', CURRENT_DATE, CURRENT_DATE + INTERVAL '365 days'
WHERE NOT EXISTS (SELECT 1 FROM promotions WHERE promo_code = 'STYLE10');

-- Слоты на 21 день вперёд для всех активных мастеров.
INSERT INTO schedule_slots (master_id, date, time_start, time_end)
SELECT m.id, d::date, t::time, (t::time + INTERVAL '1 hour')::time
FROM masters m
CROSS JOIN generate_series(CURRENT_DATE, CURRENT_DATE + INTERVAL '20 days', INTERVAL '1 day') d
CROSS JOIN unnest(ARRAY['10:00','11:30','13:00','15:00','16:30','18:00','19:30']) t
ON CONFLICT (master_id, date, time_start) DO NOTHING;
