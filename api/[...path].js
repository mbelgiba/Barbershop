import pg from 'pg';
import { createHash, createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { sendSms, sendWhatsApp } from '../server/notifications.js';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1, ssl: { rejectUnauthorized: false } });
const hash = value => createHash('sha256').update(value).digest('hex');
const now = () => new Date().toISOString().slice(0, 10);
const json = (res, status, value) => res.status(status).json(value);
const sql = (text, params = []) => pool.query(text, params).then(r => r.rows);
const one = async (text, params = []) => (await sql(text, params))[0];
const parse = req => typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
const same = (a, b) => { const x=Buffer.from(a || ''), y=Buffer.from(b || ''); return x.length === y.length && timingSafeEqual(x,y); };

function authToken() {
  const login = process.env.ADMIN_LOGIN;
  const secret = process.env.JWT_SECRET;
  if (!login || !secret) throw Error('Не заданы ADMIN_LOGIN и JWT_SECRET');
  const payload = Buffer.from(JSON.stringify({ login, exp: Date.now() + 12 * 60 * 60 * 1000 })).toString('base64url');
  return `${payload}.${createHmac('sha256', secret).update(payload).digest('base64url')}`;
}
function admin(req) {
  try {
    const [payload, signature] = (req.headers.authorization || '').replace('Bearer ', '').split('.');
    const expected = createHmac('sha256', process.env.JWT_SECRET || '').update(payload).digest('base64url');
    if (!signature || !same(signature, expected)) return false;
    return JSON.parse(Buffer.from(payload, 'base64url')).exp > Date.now();
  } catch { return false; }
}
async function requestCode(phone) {
  const code = String(randomInt(100000, 1000000));
  await sql('INSERT INTO phone_verifications(phone,code_hash,expires_at) VALUES ($1,$2,NOW()+INTERVAL \'5 minutes\')', [phone, hash(code)]);
  await sendSms(phone, `Style: код подтверждения ${code}. Он действует 5 минут.`);
  return process.env.SMS_PROVIDER === 'mock' ? code : undefined;
}
async function requireAdmin(req, res) { if (!admin(req)) { json(res, 401, { error: 'Требуется вход администратора' }); return false; } return true; }

export default async function handler(req, res) {
  try {
    if (!process.env.DATABASE_URL) return json(res, 500, { error: 'DATABASE_URL не задан в Vercel Environment Variables' });
    const path = new URL(req.url, 'https://style.local').pathname;
    const method = req.method;
    const body = () => parse(req);

    if (method === 'GET' && path === '/api/health') {
      const counts = await one('SELECT (SELECT COUNT(*) FROM services)::int services, (SELECT COUNT(*) FROM masters)::int masters, (SELECT COUNT(*) FROM schedule_slots)::int slots');
      return json(res, 200, { ok: true, database: 'connected', ...counts, adminConfigured: Boolean(process.env.ADMIN_LOGIN && process.env.ADMIN_PASSWORD && process.env.JWT_SECRET) });
    }

    if (method === 'POST' && path === '/api/auth/login') {
      const x = body(); const expected = process.env.ADMIN_PASSWORD || '';
      const valid = x.login === process.env.ADMIN_LOGIN && expected && same(x.password, expected);
      return valid ? json(res, 200, { token: authToken(), user: { login: x.login, name: 'Владелец Style', role: 'owner' } }) : json(res, 401, { error: 'Неверный логин или пароль' });
    }
    if (method === 'GET' && path === '/api/services') return json(res, 200, await sql('SELECT * FROM services WHERE is_active=true ORDER BY id'));
    if (method === 'GET' && path === '/api/masters') return json(res, 200, await sql('SELECT * FROM masters WHERE is_active=true ORDER BY id'));
    if (method === 'GET' && path === '/api/promotions') return json(res, 200, await sql('SELECT * FROM promotions WHERE is_active=true AND valid_to>=CURRENT_DATE ORDER BY id'));
    if (method === 'GET' && path === '/api/reviews') return json(res, 200, await sql('SELECT r.*,m.name master_name FROM reviews r JOIN masters m ON m.id=r.master_id ORDER BY r.created_at DESC LIMIT 8'));
    const portfolio = path.match(/^\/api\/masters\/(\d+)\/portfolio$/); if (method==='GET' && portfolio) return json(res,200,await sql('SELECT * FROM master_portfolio WHERE master_id=$1 ORDER BY id DESC',[portfolio[1]]));
    if (method === 'GET' && path === '/api/slots') { const u = new URL(req.url, 'https://style.local'); return json(res, 200, await sql('SELECT * FROM schedule_slots WHERE master_id=$1 AND date=$2 AND is_booked=false ORDER BY time_start', [u.searchParams.get('master'), u.searchParams.get('date')])); }
    if (method === 'POST' && path === '/api/phone/request') { const x = body(); if (!x.phone) return json(res, 400, { error: 'Укажите телефон' }); const devCode = await requestCode(x.phone); return json(res, 200, { ok: true, ...(devCode ? { devCode } : {}) }); }
    if (method === 'POST' && path === '/api/phone/verify') { const x = body(); const row = await one('SELECT * FROM phone_verifications WHERE phone=$1 AND expires_at>NOW() ORDER BY id DESC LIMIT 1', [x.phone]); if (!row || row.code_hash !== hash(x.code || '')) return json(res, 400, { error: 'Неверный или просроченный код' }); const token = randomUUID(); await sql('UPDATE phone_verifications SET verified_at=NOW(), code_hash=$1 WHERE id=$2', [hash(token), row.id]); return json(res, 200, { verificationToken: token }); }
    if (method === 'POST' && path === '/api/promotions/validate') { const x = body(); const p = await one('SELECT * FROM promotions WHERE UPPER(promo_code)=UPPER($1) AND is_active=true AND valid_from<=CURRENT_DATE AND valid_to>=CURRENT_DATE', [x.code || '']); return p ? json(res, 200, { title: p.title, discountPercent: p.discount_percent }) : json(res, 404, { error: 'Промокод не найден или истёк' }); }
    if (method === 'POST' && path === '/api/bookings') {
      const x = body(); const verified = await one('SELECT id FROM phone_verifications WHERE phone=$1 AND code_hash=$2 AND verified_at IS NOT NULL AND expires_at>NOW() ORDER BY id DESC LIMIT 1', [x.phone, hash(x.verificationToken || '')]); if (!verified) return json(res, 403, { error: 'Сначала подтвердите номер телефона по SMS' }); const client = await pool.connect();
      try { await client.query('BEGIN'); const slot = (await client.query('SELECT * FROM schedule_slots WHERE id=$1 AND master_id=$2 AND is_booked=false FOR UPDATE', [x.slotId, x.masterId])).rows[0]; if (!slot) throw Error('Это время уже занято. Выберите другой слот.'); const service = (await client.query('SELECT price FROM services WHERE id=$1', [x.serviceId])).rows[0]; let promo = null; if (x.promoCode) promo = (await client.query('SELECT * FROM promotions WHERE UPPER(promo_code)=UPPER($1) AND is_active=true AND valid_from<=CURRENT_DATE AND valid_to>=CURRENT_DATE', [x.promoCode])).rows[0]; const c = (await client.query('INSERT INTO clients(name,phone) VALUES($1,$2) ON CONFLICT(phone) DO UPDATE SET name=EXCLUDED.name RETURNING id', [x.name, x.phone])).rows[0]; const discount = promo ? Math.round(service.price * promo.discount_percent / 100) : 0; const booking = (await client.query('INSERT INTO bookings(client_id,master_id,service_id,slot_id,status,promo_code,discount_amount) VALUES($1,$2,$3,$4,\'confirmed\',$5,$6) RETURNING id', [c.id, x.masterId, x.serviceId, x.slotId, promo?.promo_code || null, discount])).rows[0]; await client.query('UPDATE schedule_slots SET is_booked=true WHERE id=$1', [x.slotId]); await client.query('INSERT INTO notifications_log(client_id,type,message) VALUES($1,\'sms\',$2)', [c.id, `Style: вы записаны на ${slot.date} в ${slot.time_start}`]); await client.query('COMMIT'); sendSms(x.phone, `Style: вы записаны на ${slot.date} в ${slot.time_start}. До встречи!`).catch(console.error); sendWhatsApp(x.phone, `Style: запись ${slot.date} ${slot.time_start}`).catch(console.error); return json(res, 201, { id: booking.id, price: service.price - discount, discount, message: 'Запись подтверждена' }); } catch (e) { await client.query('ROLLBACK'); return json(res, 409, { error: e.message }); } finally { client.release(); }
    }
    if(method==='POST' && path==='/api/account/bookings'){const x=body();const verified=await one('SELECT id FROM phone_verifications WHERE phone=$1 AND code_hash=$2 AND verified_at IS NOT NULL AND expires_at>NOW() ORDER BY id DESC LIMIT 1',[x.phone,hash(x.verificationToken||'')]);if(!verified)return json(res,403,{error:'Подтвердите номер по SMS'});const client=await one('SELECT * FROM clients WHERE phone=$1',[x.phone]);if(!client)return json(res,200,{client:null,bookings:[],offers:[]});const bookings=await sql(`SELECT b.id,b.status,b.discount_amount,b.created_at,m.name master_name,s.name service_name,s.price,sl.date,sl.time_start FROM bookings b JOIN masters m ON m.id=b.master_id JOIN services s ON s.id=b.service_id JOIN schedule_slots sl ON sl.id=b.slot_id WHERE b.client_id=$1 ORDER BY sl.date DESC,sl.time_start DESC`,[client.id]);const offers=await sql('SELECT * FROM client_offers WHERE client_id=$1 AND is_used=false AND (valid_to IS NULL OR valid_to>=CURRENT_DATE)',[client.id]);return json(res,200,{client,bookings,offers});}
    const accountBooking=path.match(/^\/api\/account\/bookings\/(\d+)$/);if(method==='PATCH'&&accountBooking){const x=body(),verified=await one('SELECT id FROM phone_verifications WHERE phone=$1 AND code_hash=$2 AND verified_at IS NOT NULL AND expires_at>NOW() ORDER BY id DESC LIMIT 1',[x.phone,hash(x.verificationToken||'')]);if(!verified)return json(res,403,{error:'Подтвердите номер'});const b=await one('SELECT b.*,c.phone FROM bookings b JOIN clients c ON c.id=b.client_id WHERE b.id=$1',[accountBooking[1]]);if(!b||b.phone!==x.phone)return json(res,404,{error:'Запись не найдена'});if(x.action==='cancel'){await sql(`UPDATE bookings SET status='cancelled',cancel_reason=$1 WHERE id=$2`,[x.reason||'Отменено клиентом',b.id]);await sql('UPDATE schedule_slots SET is_booked=false WHERE id=$1',[b.slot_id]);return json(res,200,{ok:true});}if(x.action==='reschedule'&&x.slotId){const target=await one('SELECT id FROM schedule_slots WHERE id=$1 AND is_booked=false FOR UPDATE',[x.slotId]);if(!target)return json(res,409,{error:'Слот уже занят'});await sql('UPDATE schedule_slots SET is_booked=false WHERE id=$1',[b.slot_id]);await sql('UPDATE schedule_slots SET is_booked=true WHERE id=$1',[x.slotId]);await sql(`UPDATE bookings SET slot_id=$1,status='confirmed' WHERE id=$2`,[x.slotId,b.id]);return json(res,200,{ok:true});}return json(res,400,{error:'Неизвестное действие'});}
    if(method==='POST'&&path==='/api/reviews'){const x=body(),verified=await one('SELECT id FROM phone_verifications WHERE phone=$1 AND code_hash=$2 AND verified_at IS NOT NULL AND expires_at>NOW() ORDER BY id DESC LIMIT 1',[x.phone,hash(x.verificationToken||'')]);if(!verified)return json(res,403,{error:'Подтвердите номер'});const b=await one(`SELECT b.*,c.phone FROM bookings b JOIN clients c ON c.id=b.client_id WHERE b.id=$1 AND b.status='completed'`,[x.bookingId]);if(!b||b.phone!==x.phone)return json(res,400,{error:'Отзыв доступен после визита'});await sql('INSERT INTO reviews(master_id,client_id,rating,text) VALUES($1,$2,$3,$4)',[b.master_id,b.client_id,x.rating,x.text||'']);return json(res,201,{ok:true});}
    if (!(await requireAdmin(req, res))) return;
    if (method === 'GET' && path === '/api/admin/analytics') return json(res, 200, await one(`SELECT (SELECT COUNT(*) FROM bookings WHERE status!='cancelled')::int bookings,(SELECT COUNT(*) FROM clients)::int clients,(SELECT COALESCE(SUM(s.price-b.discount_amount),0) FROM bookings b JOIN services s ON s.id=b.service_id WHERE b.status IN ('confirmed','completed'))::int revenue,(SELECT COUNT(*) FROM schedule_slots WHERE date=CURRENT_DATE AND is_booked=true)::int today_bookings`));
    if (method === 'GET' && path === '/api/admin/bookings') return json(res, 200, await sql(`SELECT b.id,b.status,b.created_at,c.name client_name,c.phone,m.name master_name,s.name service_name,s.price,sl.date,sl.time_start FROM bookings b JOIN clients c ON c.id=b.client_id JOIN masters m ON m.id=b.master_id JOIN services s ON s.id=b.service_id JOIN schedule_slots sl ON sl.id=b.slot_id ORDER BY sl.date,sl.time_start`));
    if (method === 'GET' && path === '/api/admin/clients') return json(res, 200, await sql(`SELECT c.*,COUNT(b.id)::int bookings_count,COALESCE(SUM(s.price-b.discount_amount),0)::int spent FROM clients c LEFT JOIN bookings b ON b.client_id=c.id AND b.status!='cancelled' LEFT JOIN services s ON s.id=b.service_id GROUP BY c.id ORDER BY c.created_at DESC`));
    const resource = path.match(/^\/api\/admin\/(services|masters|promotions)\/?(\d+)?$/); if (resource) return crud(req, res, resource[1], resource[2], body);
    if (method === 'GET' && path === '/api/admin/slots') { const u = new URL(req.url, 'https://style.local'); return json(res, 200, await sql('SELECT sl.*,m.name master_name FROM schedule_slots sl JOIN masters m ON m.id=sl.master_id WHERE sl.date=$1 ORDER BY m.id,sl.time_start', [u.searchParams.get('date') || now()])); }
    if (method === 'GET' && path === '/api/admin/calendar') { const u=new URL(req.url,'https://style.local'); return json(res,200,await sql(`SELECT sl.*,m.name master_name,b.id booking_id,b.status,c.name client_name,s.name service_name FROM schedule_slots sl JOIN masters m ON m.id=sl.master_id LEFT JOIN bookings b ON b.slot_id=sl.id AND b.status!='cancelled' LEFT JOIN clients c ON c.id=b.client_id LEFT JOIN services s ON s.id=b.service_id WHERE sl.date BETWEEN $1 AND $2 ORDER BY sl.date,sl.time_start`,[u.searchParams.get('from')||now(),u.searchParams.get('to')||now()])); }
    if (method === 'POST' && path === '/api/admin/slots') { const x = body(); return json(res, 201, await one('INSERT INTO schedule_slots(master_id,date,time_start,time_end) VALUES($1,$2,$3,$4) RETURNING id', [x.master_id,x.date,x.time_start,x.time_end])); }
    const slot = path.match(/^\/api\/admin\/slots\/(\d+)$/); if (slot) { if (method === 'PATCH') { const x=body(); await sql('UPDATE schedule_slots SET is_booked=$1 WHERE id=$2',[!!x.is_booked,slot[1]]); return json(res,200,{ok:true}); } if(method==='DELETE'){await sql('DELETE FROM schedule_slots WHERE id=$1',[slot[1]]);return res.status(204).end();} }
    const booking = path.match(/^\/api\/admin\/bookings\/(\d+)$/); if (booking && method === 'PATCH') { const x=body(); if (x.status==='cancelled') { const old=await one('SELECT slot_id FROM bookings WHERE id=$1',[booking[1]]); await sql('UPDATE bookings SET status=$1 WHERE id=$2',[x.status,booking[1]]); if(old) await sql('UPDATE schedule_slots SET is_booked=false WHERE id=$1',[old.slot_id]); } else if(x.slot_id) { const old=await one('SELECT slot_id FROM bookings WHERE id=$1',[booking[1]]); const target=await one('SELECT id FROM schedule_slots WHERE id=$1 AND is_booked=false FOR UPDATE',[x.slot_id]); if(!target)return json(res,409,{error:'Новый слот уже занят'}); await sql('UPDATE schedule_slots SET is_booked=false WHERE id=$1',[old.slot_id]); await sql('UPDATE schedule_slots SET is_booked=true WHERE id=$1',[x.slot_id]); await sql('UPDATE bookings SET slot_id=$1,status=$2 WHERE id=$3',[x.slot_id,x.status||'confirmed',booking[1]]); } else await sql('UPDATE bookings SET status=$1 WHERE id=$2',[x.status||'confirmed',booking[1]]); return json(res,200,{ok:true}); }
    const clientPath = path.match(/^\/api\/admin\/clients\/(\d+)$/); if (clientPath && method === 'PATCH') { const x=body(); await sql('UPDATE clients SET bonus_points=$1,visits_count=$2 WHERE id=$3',[Number(x.bonus_points||0),Number(x.visits_count||0),clientPath[1]]); return json(res,200,{ok:true}); }
    if (method==='POST' && path==='/api/admin/reviews') { const x=body(); return json(res,201,await one('INSERT INTO reviews(master_id,client_id,rating,text) VALUES($1,$2,$3,$4) RETURNING id',[x.master_id,x.client_id||null,x.rating,x.text||''])); }
    const review = path.match(/^\/api\/admin\/reviews\/(\d+)$/); if(review && method==='DELETE'){await sql('DELETE FROM reviews WHERE id=$1',[review[1]]);return res.status(204).end();}
    return json(res, 404, { error: 'Маршрут не найден' });
  } catch (e) { console.error(e); return json(res, 500, { error: e.message || 'Ошибка сервера' }); }
}
async function crud(req, res, resource, id, body) {
  const table = resource; const fields = resource === 'services' ? ['name','category','description','price','duration_min','is_active'] : resource === 'masters' ? ['name','photo','specialization','bio','rating','is_active'] : ['title','description','discount_percent','promo_code','valid_from','valid_to','is_active'];
  if (req.method === 'GET') return json(res, 200, await sql(`SELECT * FROM ${table} ORDER BY id`));
  if (req.method === 'DELETE' && id) { await sql(`DELETE FROM ${table} WHERE id=$1`, [id]); return res.status(204).end(); }
  const x = body(); const values = fields.map(f => f === 'is_active' ? (x[f] === undefined ? true : !!x[f]) : x[f]);
  if (req.method === 'POST') { const marks = fields.map((_,i)=>`$${i+1}`).join(','); return json(res, 201, await one(`INSERT INTO ${table}(${fields.join(',')}) VALUES(${marks}) RETURNING id`, values)); }
  if (req.method === 'PATCH' && id) { const sets = fields.map((f,i)=>`${f}=$${i+1}`).join(','); await sql(`UPDATE ${table} SET ${sets} WHERE id=$${fields.length+1}`, [...values,id]); return json(res, 200, { ok:true }); }
  return json(res, 405, { error:'Метод не поддерживается' });
}
