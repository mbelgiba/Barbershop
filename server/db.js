import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const file = join(process.cwd(), 'data', 'style.sqlite');
mkdirSync(dirname(file), { recursive: true });
export const db = new DatabaseSync(file);
db.exec('PRAGMA foreign_keys = ON');

export function migrate() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS admins (id INTEGER PRIMARY KEY, login TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'owner', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS services (id INTEGER PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL, description TEXT, price INTEGER NOT NULL, duration_min INTEGER NOT NULL, photo TEXT, is_active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS masters (id INTEGER PRIMARY KEY, name TEXT NOT NULL, photo TEXT, specialization TEXT, bio TEXT, rating REAL NOT NULL DEFAULT 5, is_active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS master_services (master_id INTEGER NOT NULL REFERENCES masters(id) ON DELETE CASCADE, service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE, PRIMARY KEY(master_id,service_id));
    CREATE TABLE IF NOT EXISTS schedule_slots (id INTEGER PRIMARY KEY, master_id INTEGER NOT NULL REFERENCES masters(id) ON DELETE CASCADE, date TEXT NOT NULL, time_start TEXT NOT NULL, time_end TEXT NOT NULL, is_booked INTEGER NOT NULL DEFAULT 0, UNIQUE(master_id,date,time_start));
    CREATE TABLE IF NOT EXISTS clients (id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL UNIQUE, visits_count INTEGER NOT NULL DEFAULT 0, bonus_points INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS bookings (id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id), master_id INTEGER NOT NULL REFERENCES masters(id), service_id INTEGER NOT NULL REFERENCES services(id), slot_id INTEGER NOT NULL REFERENCES schedule_slots(id), status TEXT NOT NULL DEFAULT 'confirmed' CHECK(status IN ('new','confirmed','completed','cancelled')), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS reviews (id INTEGER PRIMARY KEY, master_id INTEGER NOT NULL REFERENCES masters(id), client_id INTEGER REFERENCES clients(id), rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5), text TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS promotions (id INTEGER PRIMARY KEY, title TEXT NOT NULL, description TEXT, discount_percent INTEGER NOT NULL, promo_code TEXT UNIQUE, valid_from TEXT NOT NULL, valid_to TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS notifications_log (id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id), type TEXT NOT NULL, message TEXT NOT NULL, sent_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS phone_verifications (id INTEGER PRIMARY KEY, phone TEXT NOT NULL, code_hash TEXT NOT NULL, expires_at TEXT NOT NULL, verified_at TEXT);
    CREATE TABLE IF NOT EXISTS master_portfolio (id INTEGER PRIMARY KEY, master_id INTEGER NOT NULL REFERENCES masters(id) ON DELETE CASCADE, photo TEXT NOT NULL, caption TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS master_time_off (id INTEGER PRIMARY KEY, master_id INTEGER NOT NULL REFERENCES masters(id) ON DELETE CASCADE, date_from TEXT NOT NULL, date_to TEXT NOT NULL, reason TEXT);
    CREATE TABLE IF NOT EXISTS payment_intents (id INTEGER PRIMARY KEY, booking_id INTEGER NOT NULL REFERENCES bookings(id), amount INTEGER NOT NULL, provider TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', external_id TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS client_offers (id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE, title TEXT NOT NULL, promo_code TEXT, valid_to TEXT, is_used INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
  `);
  try { db.exec("ALTER TABLE bookings ADD COLUMN promo_code TEXT"); } catch {}
  try { db.exec("ALTER TABLE bookings ADD COLUMN discount_amount INTEGER NOT NULL DEFAULT 0"); } catch {}
  try { db.exec("ALTER TABLE bookings ADD COLUMN cancel_reason TEXT"); } catch {}
  try { db.exec("ALTER TABLE bookings ADD COLUMN client_note TEXT"); } catch {}
  try { db.exec("ALTER TABLE promotions ADD COLUMN usage_limit INTEGER"); } catch {}
  try { db.exec("ALTER TABLE promotions ADD COLUMN used_count INTEGER NOT NULL DEFAULT 0"); } catch {}
  if (!db.prepare('SELECT id FROM admins LIMIT 1').get()) seed();
}

function seed() {
  db.prepare('INSERT INTO admins (login,password_hash,name,role) VALUES (?,?,?,?)').run('admin', hash('style2026'), 'Владелец Style', 'owner');
  const services=[['Мужская стрижка','Стрижки','Форма, характер, точность',1000,45],['Женская стрижка','Стрижки','Стрижка с заботой о волосах',1500,60],['Борода и усы','Борода','Оформление и моделирование',1200,30],['Укладка','Укладки','На каждый день и особый вечер',1800,45],['Окрашивание','Окрашивание','Тон, который идёт именно вам',4500,120],['Массаж головы','Массаж','Расслабление и уход',1500,25]];
  const addS=db.prepare('INSERT INTO services(name,category,description,price,duration_min) VALUES (?,?,?,?,?)'); services.forEach(x=>addS.run(...x));
  const masters=[['Арсен Ахметов','https://images.unsplash.com/photo-1567894340315-735d7c361db0?auto=format&fit=crop&w=900&q=85','Барбер · мужские стрижки','Чёткие формы и безупречный фейд',4.9],['Алина Мусаева','https://images.unsplash.com/photo-1583195763986-0231686dcd43?auto=format&fit=crop&w=900&q=85','Стилист · женские стрижки','Лёгкие формы, которые идут именно вам',5],['Данияр Ким','https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?auto=format&fit=crop&w=900&q=85','Барбер · борода и фейд','Точность, детали и классическая школа',4.8]];
  const addM=db.prepare('INSERT INTO masters(name,photo,specialization,bio,rating) VALUES (?,?,?,?,?)'); masters.forEach(x=>addM.run(...x));
  for(let m=1;m<=3;m++) for(let s=1;s<=6;s++) db.prepare('INSERT INTO master_services VALUES (?,?)').run(m,s);
  const addSlot=db.prepare('INSERT INTO schedule_slots(master_id,date,time_start,time_end) VALUES (?,?,?,?)');
  for(let day=0;day<21;day++){const date=new Date();date.setDate(date.getDate()+day);const iso=date.toISOString().slice(0,10);for(let m=1;m<=3;m++) ['10:00','11:30','13:00','15:00','16:30','18:00','19:30'].forEach(t=>addSlot.run(m,iso,t,`${String(+t.slice(0,2)+1).padStart(2,'0')}:${t.slice(3)}`))}
  db.prepare('INSERT INTO promotions(title,description,discount_percent,promo_code,valid_from,valid_to) VALUES (?,?,?,?,?,?)').run('Первая стрижка —10%','Скажите код при визите и получите скидку.',10,'STYLE10','2026-01-01','2026-12-31');
}
export function hash(value) { return Buffer.from(value).toString('base64url'); }
