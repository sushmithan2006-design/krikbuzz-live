import test from 'node:test';
import assert from 'node:assert';
import {spawn} from 'node:child_process';
import {bowl,points,answer,stats} from '../game.js';
test('wide is not a legal ball; scoring rules',()=>{
  const b=bowl(null,()=>0.01); assert.equal(b.overs,'0.0'); assert.equal(b.score,1);
  assert.deepEqual([points(1,1),points(1,2),points(0,2)],[10,3,0]);
  assert.match(answer('unknown',stats([b])),/can't answer/);
});
test('API contract',async t=>{
  const p=spawn(process.execPath,['server.js'],{env:{...process.env,PORT:'3999',DB_PATH:':memory:',BALL_MS:'200',LLM_API_KEY:''}});
  t.after(()=>p.kill()); await new Promise(r=>p.stdout.once('data',r));
  const u='http://localhost:3999/api', post=(path,body,token)=>fetch(u+path,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify(body)});
  assert.equal((await (await fetch(u+'/health')).json()).status,'ok');
  const {token}=await (await post('/auth/signup',{email:'a@b.co',password:'secret1',name:'A'})).json();
  assert.equal((await post('/matches/demo/simulate',{},token)).status,403);
  assert.equal((await post('/matches/demo/chat',{text:'you idiot'},token)).status,422);
  for(let i=0;i<4;i++)assert.equal((await post('/matches/demo/chat',{text:'hi'},token)).status,201);
  assert.equal((await post('/matches/demo/chat',{text:'hi'},token)).status,429);
  const ws=new WebSocket('ws://localhost:3999/ws?matchId=demo&since=0'), got=[];
  await new Promise(r=>ws.onmessage=e=>{const d=JSON.parse(e.data);if(d.type==='ball'&&got.push(d.seq)===5)r()});
  ws.close(); assert.deepEqual(got,[1,2,3,4,5]);
});
test('bye is legal and not credited to the batter',async()=>{
  const b=bowl(null,()=>0.115); assert.equal(b.overs,'0.1');
  assert.equal(Object.values(stats([b]).bat)[0],0);
});
test('50 clients get the same balls within 1s',async t=>{
  const p=spawn(process.execPath,['server.js'],{env:{...process.env,PORT:'3998',DB_PATH:':memory:',BALL_MS:'500',LLM_API_KEY:''}});
  t.after(()=>p.kill()); await new Promise(r=>p.stdout.once('data',r));
  let worst=0;
  const got=await Promise.all(Array.from({length:50},()=>new Promise(done=>{
    const ws=new WebSocket('ws://localhost:3998/ws?matchId=demo&since=0'), seqs=[];
    ws.onmessage=e=>{const d=JSON.parse(e.data);if(d.type!=='ball'||seqs.length===6)return;
      seqs.push(d.seq); if(d.seq>2)worst=Math.max(worst,Date.now()-d.at);
      if(seqs.length===6){ws.close();done(seqs.join())}};
  })));
  assert.deepEqual(new Set(got),new Set(['1,2,3,4,5,6'])); assert.ok(worst<1000);
  t.diagnostic(`slowest delivery ${worst} ms`);
});
test('signed-in fan can chat and ask',async t=>{
  const p=spawn(process.execPath,['server.js'],{env:{...process.env,PORT:'3996',DB_PATH:':memory:',BALL_MS:'100',LLM_API_KEY:''}});
  t.after(()=>p.kill()); await new Promise(r=>p.stdout.once('data',r));
  const post=async(path,body,token)=>{const r=await fetch('http://localhost:3996/api'+path,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify(body)});return {status:r.status,...await r.json()}};
  assert.equal((await post('/matches/demo/ask',{question:'score?'})).status,401);
  const {token}=await post('/auth/signup',{email:'x@y.co',password:'secret1',name:'X'});
  await new Promise(r=>setTimeout(r,400));
  assert.equal((await post('/matches/demo/chat',{text:'great shot'},token)).text,'great shot');
  for(const question of ['What is the score?','Who is the top scorer?','Who is batting?','Who is bowling?','What is the run rate?']){
    const {answer}=await post('/matches/demo/ask',{question},token);
    assert.ok(answer && !answer.startsWith("I can't"),question); t.diagnostic(`${question} -> ${answer}`);
  }
});
