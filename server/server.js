import express from 'express';
import {createServer} from 'node:http';
import {WebSocketServer} from 'ws';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes,scryptSync,createHmac,timingSafeEqual} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import * as G from './game.js';
import * as AI from './ai.js';

const db=new DatabaseSync(process.env.DB_PATH??'krikbuzz.db');
db.exec(`create table if not exists users(id integer primary key,email text unique,name text,pass text,role text);
create table if not exists balls(seq integer primary key,innings int,over int,data text);
create table if not exists preds(user int,innings int,over int,bucket int,points int,primary key(user,innings,over));
create table if not exists chat(id integer primary key,name text,text text,at int);`);
const SECRET=process.env.SECRET||randomBytes(32).toString('hex');
const hash=(p,salt=randomBytes(16).toString('hex'))=>salt+':'+scryptSync(p,salt,32).toString('hex');
const same=(a,b)=>a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const sign=d=>createHmac('sha256',SECRET).update(d).digest('base64url');
const session=u=>{const d=Buffer.from(JSON.stringify({id:u.id,exp:Date.now()+864e5})).toString('base64url');
  return {token:d+'.'+sign(d),user:{id:u.id,email:u.email,name:u.name,role:u.role}}};
const addUser=(email,pass,name,role)=>db.prepare('insert into users(email,name,pass,role) values(?,?,?,?) returning *').get(email,name,hash(pass),role);
const {ADMIN_EMAIL:ae,ADMIN_PASSWORD:ap}=process.env;
if(ae&&ap&&!db.prepare('select 1 from users where email=?').get(ae.toLowerCase()))addUser(ae.toLowerCase(),ap,'Admin','admin');

const fail=(res,code,error)=>res.status(code).json({error});
const auth=(req,res,next)=>{
  const [d,s]=(req.headers.authorization??'').replace('Bearer ','').split('.');
  if(d&&s&&same(s,sign(d))){const p=JSON.parse(Buffer.from(d,'base64url'));
    if(p.exp>Date.now())req.user=db.prepare('select * from users where id=?').get(p.id)}
  req.user?next():fail(res,401,'Log in first');
};
const parse=r=>JSON.parse(r.data);
const pub=({state,...b})=>b;
const since=n=>db.prepare('select data from balls where seq>? order by seq').all(Number(n)||0).map(r=>pub(parse(r)));
const lastRow=db.prepare('select data from balls order by seq desc limit 1').get();
let last=lastRow?parse(lastRow):null, aiBusy=false;

const app=express(), server=createServer(app), wss=new WebSocketServer({noServer:true});
const send=m=>{const s=JSON.stringify(m);for(const c of wss.clients)if(c.readyState===1)c.send(s)};
server.on('upgrade',(req,sock,head)=>{
  const u=new URL(req.url,'http://x');
  if(u.pathname!=='/ws'||u.searchParams.get('matchId')!=='demo')return sock.destroy();
  wss.handleUpgrade(req,sock,head,ws=>{
    ws.on('error',()=>{});
    // Synchronous replay: no live ball can slip in between
    for(const b of since(u.searchParams.get('since')))ws.send(JSON.stringify(b));
  });
});

const save=b=>db.prepare('update balls set data=? where seq=?').run(JSON.stringify(b),b.seq);
function deliver(){
  const b=G.bowl(last); b.commentary=G.template(b); b.at=Date.now(); last=b;
  db.prepare('insert into balls values(?,?,?,?)').run(b.seq,b.innings,b.over,JSON.stringify(b));
  send(pub(b));
  if(G.ended(b.state)||(b.extra!=='wd'&&b.extra!=='nb'&&b.state.legal%6===0)){
    const runs=db.prepare('select data from balls where innings=? and over=?').all(b.innings,b.over).reduce((n,r)=>n+parse(r).runs,0);
    for(const p of db.prepare('select rowid,bucket from preds where innings=? and over=?').all(b.innings,b.over))
      db.prepare('update preds set points=? where rowid=?').run(G.points(p.bucket,G.bucket(runs)),p.rowid);
  }
  if(G.ended(b.state)){
    const facts=G.summary(db.prepare('select data from balls where innings=? order by seq').all(b.innings).map(parse));
    AI.headline(facts).then(h=>send({type:'summary',text:h+facts}));
  }
  if(!aiBusy){aiBusy=true;AI.commentary(b).then(t=>{if(t){b.commentary=t;save(b);send({type:'commentary',seq:b.seq,text:t})}}).finally(()=>aiBusy=false)}
  return pub(b);
}

app.use(express.json({limit:'4kb'}),express.static(fileURLToPath(new URL('../client/dist',import.meta.url))));
const dist=fileURLToPath(new URL('../client/dist/index.html',import.meta.url));
app.use((req,res,next)=>req.method==='GET'&&!req.path.startsWith('/api')?res.sendFile(dist):next());
app.get('/api/matches/:id/results',(q,res)=>res.json({results:db.prepare('select data from balls where seq in (select max(seq) from balls group by innings) order by seq desc limit 11').all().map(parse).filter(b=>G.ended(b.state)).map(({innings,score,wickets,overs,target})=>({innings,score,wickets,overs,target}))}));
app.get('/api/health',(q,res)=>res.json({status:'ok'}));
app.post('/api/auth/signup',(req,res)=>{
  const {email,password,name}=req.body??{};
  if(![email,password,name].every(v=>typeof v==='string'&&v.trim())||!email.includes('@')||password.length<6)return fail(res,400,'Name, valid email and 6+ character password required');
  try{res.status(201).json(session(addUser(email.toLowerCase(),password,name.slice(0,30),'fan')))}catch{fail(res,409,'Email already registered')}
});
app.post('/api/auth/login',(req,res)=>{
  const {email,password}=req.body??{};
  const u=db.prepare('select * from users where email=?').get(String(email).toLowerCase());
  u&&same(hash(String(password),u.pass.split(':')[0]),u.pass)?res.json(session(u)):fail(res,401,'Wrong email or password');
});
app.param('id',(req,res,next,id)=>id==='demo'?next():fail(res,404,'Match not found'));
app.get('/api/matches',(q,res)=>res.json({matches:[{id:'demo',name:'Mumbai Mavericks v Bengaluru Blazers',status:'live',score:last&&pub(last),nextOver:G.nextOver(last)}]}));
app.get('/api/matches/:id/scorecard',(q,res)=>res.json(G.scorecard(last?db.prepare('select data from balls where innings=? order by seq').all(last.innings).map(parse):[])));
app.get('/api/matches/:id/balls',(req,res)=>res.json({balls:since(req.query.since)}));
app.post('/api/matches/:id/predictions',auth,(req,res)=>{
  const {innings,over,bucket}=req.body??{}, i=['0-5','6-10','11+'].indexOf(bucket), open=G.nextOver(last);
  if(i<0)return fail(res,400,'bucket must be 0-5, 6-10 or 11+');
  if(innings!==open.innings||over!==open.over)return fail(res,409,`Locked. Open now: innings ${open.innings}, over ${open.over}`);
  try{db.prepare('insert into preds values(?,?,?,?,null)').run(req.user.id,innings,over,i);res.status(201).json({innings,over,bucket})}
  catch{fail(res,409,'You already predicted this over')}
});
app.get('/api/matches/:id/leaderboard',(q,res)=>res.json({leaderboard:db.prepare('select u.name,coalesce(sum(p.points),0) points from preds p join users u on u.id=p.user group by u.id order by points desc limit 20').all()}));
const hits=new Map();
app.get('/api/matches/:id/chat',(q,res)=>res.json({messages:db.prepare('select * from chat order by id desc limit 30').all().reverse()}));
app.post('/api/matches/:id/chat',auth,async(req,res)=>{
  const now=Date.now(), recent=(hits.get(req.user.id)??[]).filter(t=>now-t<10000);
  if(recent.length>=5)return fail(res,429,'Slow down: 5 messages per 10 seconds');
  hits.set(req.user.id,[...recent,now]);
  const text=String(req.body?.text??'').trim().slice(0,200);
  if(!text)return fail(res,400,'Message is empty');
  if(await AI.abusive(text))return fail(res,422,'Message blocked by moderation');
  const m=db.prepare('insert into chat(name,text,at) values(?,?,?) returning *').get(req.user.name,text,now);
  send({type:'chat',...m});res.status(201).json(m);
});
app.post('/api/matches/:id/ask',auth,async(req,res)=>{
  const q=String(req.body?.question??'').slice(0,200);
  const s=G.stats(last?db.prepare('select data from balls where innings=? order by seq').all(last.innings).map(parse):[]);
  const player=[...G.BAT,...G.BOWL].find(n=>q.toLowerCase().includes(n.split(' ')[1].toLowerCase()));
  res.json({answer:G.answer(await AI.intent(q,player),s,player)});
});
app.post('/api/matches/:id/simulate',auth,(req,res)=>req.user.role==='admin'?res.json(deliver()):fail(res,403,'Admin only'));

let running=true;
app.post('/api/admin/simulator',auth,(req,res)=>{
  if(req.user.role!=='admin')return fail(res,403,'Admin only');
  running=req.body?.running===true; res.json({running});
});
setInterval(()=>running&&deliver(),Number(process.env.BALL_MS)||2500);
server.listen(process.env.PORT||3000,()=>console.log('http://localhost:'+(process.env.PORT||3000)));
