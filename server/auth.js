import { randomUUID } from 'node:crypto';
import { db, hash } from './db.js';
const sessions=new Map();
export function login(login,password){const user=db.prepare('SELECT id,login,name,role FROM admins WHERE login=? AND password_hash=?').get(login,hash(password));if(!user)return null;const token=randomUUID();sessions.set(token,{...user,expires:Date.now()+1000*60*60*12});return {token,user};}
export function requireAdmin(req,res){const token=(req.headers.authorization||'').replace('Bearer ','');const session=sessions.get(token);if(!session||session.expires<Date.now()){json(res,401,{error:'Требуется вход администратора'});return null}return session;}
export function json(res,status,payload){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(payload));}
