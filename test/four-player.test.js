'use strict';
/* V3.9: 4P wide court, numeric room code, nick, presence, switch team,
   slot AI difficulty/closed, fill AI,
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
  assert.strictEqual(g.courtW,576); assert.strictEqual(g.netX,288);
  const gb=new Game({playerCount:4,seed:9}); gb.phase='play';
  gb.players[0].x=999; gb.players[3].x=-999;
  gb.step([{x:1,y:0,p:0},{x:0,y:0,p:0},{x:0,y:0,p:0},{x:-1,y:0,p:0}]);
  assert.strictEqual(gb.players[0].x,256,'left bound net-32');
  assert.strictEqual(gb.players[3].x,320,'right bound net+32');
  const g2=new Game({seed:1}); assert.strictEqual(g2.courtW,432,'2P court unchanged');
  console.log('ok - engine 2v2 wide court 576/net288, bounds, 2P 432, scores',g.scores.join('-'));
  for (let i = 0; i < 50; i++) { try { await new Promise((res, rej) => {
    require('http').get({ host: '127.0.0.1', port: PORT, path: '/health' }, r => { r.resume(); res(); }).on('error', rej);
  }); break; } catch { await sleep(200); } }
  const http=require('http');
  const login=await new Promise((res,rej)=>{ const r=http.request({host:'127.0.0.1',port:PORT,path:'/login',method:'POST',
    headers:{'Content-Type':'application/x-www-form-urlencoded'}},resp=>{resp.resume();resp.on('end',()=>res(resp));});
    r.on('error',rej); r.end('password=test-only-password'); });
  AUTH=login.headers['set-cookie'][0].split(';')[0];

  // nick required + numeric room code + presence + switch team + full
  const host=new Client('host'), guest=new Client('guest'), bad=new Client('bad'), nonick=new Client('nonick');
  await Promise.all([host,guest,bad,nonick].map(c=>c.connect()));
  nonick.send({t:'create',name:'  ',settings:{playerCount:4}});
  assert.strictEqual((await nonick.waitFor(m=>m.t==='error')).code,'nickRequired');
  console.log('ok - 暱稱必填');
  host.send({t:'create',name:'師哥',code:'123',settings:{winScore:1,fps:30,playerCount:4}});
  const hj=await host.waitFor(m=>m.t==='joined');
  assert.strictEqual(hj.code,'123'); assert.strictEqual(hj.room.courtW,576);
  bad.send({t:'join',code:'12a',name:'路人'});
  assert.strictEqual((await bad.waitFor(m=>m.t==='error')).code,'badRoomCode');
  bad.send({t:'join',code:'999',name:'路人'});
  assert.strictEqual((await bad.waitFor(m=>m.t==='error'&&m.code==='roomNotFound')).code,'roomNotFound');
  console.log('ok - 房碼只收數字、錯房碼被擋');
  guest.send({t:'join',code:'123',name:'阿明'});
  const gj=await guest.waitFor(m=>m.t==='joined'); assert.strictEqual(gj.side,1);
  const pres=await host.waitFor(m=>m.t==='playerJoined'&&m.name==='阿明');
  assert.strictEqual(pres.room.players[1].name,'阿明');
  console.log('ok - 房主即時看到好友加入（暱稱清單）');
  guest.send({t:'switchTeam'});
  const sw=await guest.waitFor(m=>m.t==='teamSwitched');
  assert.strictEqual(sw.side,2,'guest switches to right team empty slot');
  const swHost=await host.waitFor(m=>m.t==='room'&&m.room.players[2]&&m.room.players[2].name==='阿明');
  assert.strictEqual(swHost.room.players[1],null);
  guest.send({t:'switchTeam'});
  assert.strictEqual((await guest.waitFor(m=>m.t==='teamSwitched'&&m.side===1)).side,1);
  console.log('ok - 準備面板隨時切換隊伍、雙方同步');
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
  assert.strictEqual(start.snap.players.length,4); assert.strictEqual(start.snap.courtW,576);
  const snapG=await guest.waitFor(m=>m.t==='snap');
  const snapH=await host.waitFor(m=>m.t==='snap'&&m.snap.frame===snapG.snap.frame);
  assert.strictEqual(JSON.stringify(snapH.d),JSON.stringify(snapG.d));
  console.log('ok - 4人房全員準備開局，兩端快照一致');
  [host,guest,bad,nonick].forEach(c=>c.close()); await sleep(50);

  // 4 human clients
  const cs=[new Client('a'),new Client('b'),new Client('c'),new Client('d')];
  await Promise.all(cs.map(c=>c.connect()));
  cs[0].send({t:'create',name:'甲',code:'456',settings:{winScore:1,fps:30,playerCount:4}});
  const j0=await cs[0].waitFor(m=>m.t==='joined');
  for(let i=1;i<4;i++){ cs[i].send({t:'join',code:j0.code,name:'玩家'+i,code:'456'});
    const j=await cs[i].waitFor(m=>m.t==='joined'); assert.strictEqual(j.side,i); }
  const extra=new Client('extra'); await extra.connect();
  extra.send({t:'join',code:j0.code,name:'第五人',code:'456'});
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

  // host slot controls: AI difficulty change + closed slot -> 3P start
  const h3=new Client('h3'),g3=new Client('g3');
  await h3.connect(); await g3.connect();
  h3.send({t:'create',name:'房主',code:'789',settings:{winScore:1,fps:30,playerCount:4}});
  await h3.waitFor(m=>m.t==='joined');
  g3.send({t:'join',code:'789',name:'隊友'}); await g3.waitFor(m=>m.t==='joined');
  h3.send({t:'setSlot',slot:2,kind:'ai',difficulty:'easy'});
  await g3.waitFor(m=>m.t==='room'&&m.room.players[2]&&m.room.players[2].difficulty==='easy');
  h3.send({t:'setSlot',slot:2,kind:'ai',difficulty:'hard'});
  await g3.waitFor(m=>m.t==='room'&&m.room.players[2]&&m.room.players[2].difficulty==='hard');
  h3.send({t:'setSlot',slot:3,kind:'closed'});
  await g3.waitFor(m=>m.t==='room'&&m.room.players[3]&&m.room.players[3].closed);
  g3.send({t:'switchTeam'}); // right side: AI + closed, no empty slot
  assert.strictEqual((await g3.waitFor(m=>m.t==='error')).code,'noEmptySlot');
  console.log('ok - 電腦難度可改、關閉位置、無空位不能換隊');
  h3.send({t:'ready',ready:true}); g3.send({t:'ready',ready:true});
  const st3=await h3.waitFor(m=>m.t==='start');
  assert.deepStrictEqual(st3.snap.players.map(p=>p.active),[true,true,true,false]);
  assert.strictEqual(st3.snap.courtW,576);
  const sn3=await g3.waitFor(m=>m.t==='snap');
  const sn3h=await h3.waitFor(m=>m.t==='snap'&&m.snap.frame===sn3.snap.frame);
  assert.strictEqual(JSON.stringify(sn3h.d),JSON.stringify(sn3.d));
  console.log('ok - 3人開打（關閉1位）加長場地兩端一致');
  h3.close(); g3.close(); await sleep(50);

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
