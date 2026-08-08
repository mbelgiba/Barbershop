import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { migrate } from './db.js';
import { api } from './routes.js';
migrate();
const root=process.cwd(), types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json'};
http.createServer(async(req,res)=>{const url=new URL(req.url,`http://${req.headers.host}`);if(url.pathname.startsWith('/api/'))return api(req,res,url);const safe=normalize(url.pathname).replace(/^([.]{2}[\\/])+/, '');let file=join(root,safe==='\\'||safe==='/'?'index.html':safe);if(!existsSync(file)||!extname(file))file=join(root,'index.html');try{res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream'});res.end(readFileSync(file))}catch{res.writeHead(404);res.end('Не найдено')}}).listen(process.env.PORT||3000,()=>console.log('Style running at http://localhost:3000'));
