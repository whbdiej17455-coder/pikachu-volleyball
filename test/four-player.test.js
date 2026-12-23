'use strict';
/* V3.8: 4P engine, room password, nick required, presence, fill AI,
   4-client ready/start/sync, quick-4 AI fill. Spawns real server. */
const assert = require('assert');
const { spawn } = require('child_process');
const path = require('path');
const WebSocket = require('ws');
const Net = require('../shared/netcode');
const { Game } = require('../shared/engine');
function decorate(m){ if(m.d){ const st=Net.decodeState(m.d); m.snap=Net.renderSnap(st); m.state=st; } return m; }
const PORT = 18766;
const server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
  env: Object.assign({}, process.env, { PORT: String(PORT), SITE_PASSWORD: 'test-only-password',
    QUEUE_TIMEOUT_MS: '2500', READY_TIMEOUT_MS: '20000' }),
  stdio: ['ignore', 'pipe', 'pipe'],
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
let AUTH = '';
class Client {
  constructor(name){ this.name=name; this.msgs=[]; this.waiters=[]; }
  connect(){ return new Promise((res,rej)=>{
    this.ws=new WebSocket(`ws://127.0.0.1:${PORT}`,{headers:{Cookie:AUTH}});
    this.ws.on('open',res); this.ws.on('error',rej);
    this.ws.on('message',d=>{ const m=decorate(JSON.parse(d)); this.msgs.push(m);
      this.waiters=this.waiters.filter(w=>!w(m)); });
  });}
  send(o){ this.ws.send(JSON.stringify(o)); }
  waitFor(pred,timeout=20000){ const f=this.msgs.find(pred); if(f) return Promise.resolve(f);
    return new Promise((res,rej)=>{ const t=setTimeout(()=>rej(new Error(this.name+' timeout')),timeout);
      this.waiters.push(m=>{ if(pred(m)){clearTimeout(t);res(m);return true;} return false; }); }); }
  close(){ try{this.ws.close();}catch{} }
}
(async()=>{
  // engine 2v2
  const g=new Game({playerCount:4,ai:[null,'normal','normal','normal'],seed:7,winScore:5});
  for(let i=0;i<3000 && g.phase!=='ended';i++) g.step([{x:0,y:0,p:0}]);
  assert.strictEqual(g.players.length,4);
  assert.deepStrictEqual(g.players.map(p=>p.side),[0,0,1,1]);
  console.log('ok - engine 2v2 runs, sides [0,0,1,1], scores',g.scores.join('-'));
  await sleep(600);
  const http=require('http');
  const login=await new Promise((res,rej)=>{ const r=http.request({host:'127.0.0.1',port:PORT,path:'/login',method:'POST',
    headers:{'Content-Type':'application/x-www-form-urlencoded'}},resp=>{resp.resume();resp.on('end',()=>res(resp));});
    r.on('error',rej); r.end('password=test-only-password'); });
  AUTH=login.headers['set-cookie'][0].split(';')[0];

  // nick required + room password + presence + full
  const host=new Client('host'), guest=new Client('guest'), bad=new Client('bad'), nonick=new Client('nonick');
  await Promise.all([host,guest,bad,nonick].map(c=>c.connect()));
  nonick.send({t:'create',name:'  ',settings:{playerCount:4}});
  assert.strictEqual((await nonick.waitFor(m=>m.t==='error')).code,'nickRequired');
  console.log('ok - 暱稱必填');
  host.send({t:'create',name:'師哥',password:'123',settings:{winScore:1,fps:30,playerCount:4}});
  const hj=await host.waitFor(m=>m.t==='joined');
  assert.strictEqual(hj.room.playerCount,4); assert.strictEqual(hj.room.hasPassword,true);
  bad.send({t:'join',code:hj.code,name:'路人',password:'999'});
  assert.strictEqual((await bad.waitFor(m=>m.t==='error')).code,'badRoomPassword');
  console.log('ok - 房間密碼錯誤被擋');
  guest.send({t:'join',code:hj.code,name:'阿明',password:'123'});
  const gj=await guest.waitFor(m=>m.t==='joined'); assert.strictEqual(gj.side,1);
  const pres=await host.waitFor(m=>m.t==='playerJoined'&&m.name==='阿明');
  assert.strictEqual(pres.room.players[1].name,'阿明');
  console.log('ok - 房主即時看到好友加入（暱稱清單）');
  // fill AI -> 2 humans + 2 AI, both ready -> start, 4 players in snap
  host.send({t:'fillAI'});
  const filled=await guest.waitFor(m=>m.t==='aiFilled');
  assert.strictEqual(filled.room.players.filter(p=>p&&p.isAI).length,2);
  console.log('ok - 人數不足補電腦 2 名');
  host.send({t:'ready',ready:true});
  await sleep(300);
  assert(!host.msgs.some(m=>m.t==='start'),'one human ready must not start');
  guest.send({t:'ready',ready:true});
  const start=await host.waitFor(m=>m.t==='start');
  assert.strictEqual(start.snap.players.length,4);
  const snapG=await guest.waitFor(m=>m.t==='snap');
  const snapH=await host.waitFor(m=>m.t==='snap'&&m.snap.frame===snapG.snap.frame);
  assert.strictEqual(JSON.stringify(snapH.d),JSON.stringify(snapG.d));
  console.log('ok - 4人房全員準備開局，兩端快照一致');
  [host,guest,bad,nonick].forEach(c=>c.close()); await sleep(50);

  // 4 human clients
  const cs=[new Client('a'),new Client('b'),new Client('c'),new Client('d')];
  await Promise.all(cs.map(c=>c.connect()));
  cs[0].send({t:'create',name:'甲',password:'abc',settings:{winScore:1,fps:30,playerCount:4}});
  const j0=await cs[0].waitFor(m=>m.t==='joined');
  for(let i=1;i<4;i++){ cs[i].send({t:'join',code:j0.code,name:'玩家'+i,password:'abc'});
    const j=await cs[i].waitFor(m=>m.t==='joined'); assert.strictEqual(j.side,i); }
  const extra=new Client('extra'); await extra.connect();
  extra.send({t:'join',code:j0.code,name:'第五人',password:'abc'});
  assert.strictEqual((await extra.waitFor(m=>m.t==='error')).code,'roomFull');
  console.log('ok - 4人房滿提示');
  cs.forEach((c,i)=>{ if(i<3) c.send({t:'ready',ready:true}); });
  await sleep(300);
  assert(!cs[0].msgs.some(m=>m.t==='start'),'3/4 ready must not start');
  cs[3].send({t:'ready',ready:true});
  const starts=await Promise.all(cs.map(c=>c.waitFor(m=>m.t==='start')));
  assert(starts.every(m=>m.snap.players.length===4));
  console.log('ok - 4 名真人全員準備才開局');
  cs.forEach(c=>c.close()); extra.close(); await sleep(50);

  // quick 4: 2 humans, timeout fills AI
  const q1=new Client('q1'),q2=new Client('q2');
  await q1.connect(); await q2.connect();
  q1.send({t:'quick',name:'快一',settings:{winScore:1,fps:30,playerCount:4}});
  await q1.waitFor(m=>m.t==='queued');
  q2.send({t:'quick',name:'快二',settings:{winScore:1,fps:30,playerCount:4}});
  const matched=await q1.waitFor(m=>m.t==='matched',8000);
  assert.strictEqual(matched.room.players.filter(p=>p&&p.isAI).length,2);
  console.log('ok - 快速配對4人不足自動補電腦');
  q1.close(); q2.close();
  console.log('\nfour-player.test.js: all passed');
  server.kill(); process.exit(0);
})().catch(e=>{console.error('FAIL',e);server.kill();process.exit(1);});
