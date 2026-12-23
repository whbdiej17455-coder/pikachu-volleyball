'use strict';
/* Online integration: 20 two-client matches, 10 reconnects, 10 rematches,
   quick match, room full/not-found, sync consistency (both clients see the
   same score/ball/hash on the final snapshot). Spawns the real server. */
const assert = require('assert');
const { spawn } = require('child_process');
const path = require('path');
const WebSocket = require('ws');
const Net = require('../shared/netcode');
// V3.3 compact snapshots: decode into the old .snap/.hash shape for asserts
function decorate(m){ if(m.d){ const st=Net.decodeState(m.d); m.snap=Net.renderSnap(st); m.state=st; } return m; }

const PORT = 18765;
const server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
  env: Object.assign({}, process.env, { PORT: String(PORT), RECONNECT_MS: '8000', SITE_PASSWORD: 'test-only-password', QUEUE_TIMEOUT_MS: '3000', READY_TIMEOUT_MS: '2500' }),
  stdio: ['ignore', 'pipe', 'pipe'],
});
const sleep = ms => new Promise(r => setTimeout(r, ms));

let AUTH_COOKIE = '';
class Client {
  constructor(name) { this.name = name; this.msgs = []; this.waiters = []; }
  connect() {
    return new Promise((res, rej) => {
      this.ws = new WebSocket(`ws://127.0.0.1:${PORT}`, { headers: { Cookie: AUTH_COOKIE } });
      this.ws.on('open', res); this.ws.on('error', rej);
      this.ws.on('message', d => {
        const m = decorate(JSON.parse(d));
        this.msgs.push(m);
        this.waiters = this.waiters.filter(w => !w(m));
      });
    });
  }
  send(o) { this.ws.send(JSON.stringify(o)); }
  waitFor(pred, timeout = 20000) {
    const found = this.msgs.find(pred);
    if (found) return Promise.resolve(found);
    return new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error(this.name + ' timeout waiting')), timeout);
      this.waiters.push(m => { if (pred(m)) { clearTimeout(t); res(m); return true; } return false; });
    });
  }
  lastSnap() { const s = [...this.msgs].reverse().find(m => m.t === 'snap'); return s; }
  close() { try { this.ws.close(); } catch {} }
}
// P1 runs right away from serve drop (x=56) so ball grounds left -> P2 scores.
async function playQuickMatch(a, b) {
  a.send({ t: 'ready', ready: true }); b.send({ t: 'ready', ready: true });
  await a.waitFor(m => m.t === 'start');
  a.send({ t: 'input', x: 1, y: 0, p: 0 });
  const skip = setInterval(() => a.send({ t: 'input', x: 1, y: 0, p: 1 }), 400); // skip gameEnd after 70f
  try {
    const endA = await a.waitFor(m => m.t === 'snap' && m.snap.phase === 'ended', 30000);
    const endB = await b.waitFor(m => m.t === 'snap' && m.snap.phase === 'ended', 30000);
    return { endA, endB };
  } finally { clearInterval(skip); }
}

(async () => {
  for (let i = 0; i < 50; i++) { try { await new Promise((res, rej) => {
    require('http').get({ host: '127.0.0.1', port: PORT, path: '/health' }, r => { r.resume(); res(); }).on('error', rej);
  }); break; } catch { await sleep(200); } }
  // password gate: unauthenticated page redirects to /login, wrong password
  // rejected, correct password sets cookie, unauthenticated WS refused.
  const http = require('http');
  const req = (method, path, body, cookie) => new Promise((res, rej) => {
    const r = http.request({ host: '127.0.0.1', port: PORT, path, method,
      headers: Object.assign(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {},
                             cookie ? { Cookie: cookie } : {}) }, resp => {
      let d = ''; resp.on('data', c => { d += c; });
      resp.on('end', () => res({ status: resp.statusCode, headers: resp.headers, body: d }));
    });
    r.on('error', rej); if (body) r.write(body); r.end();
  });
  const gate1 = await req('GET', '/');
  assert(gate1.status === 302 && gate1.headers.location === '/login', 'unauth redirected to login');
  const gate2 = await req('POST', '/login', 'password=wrong');
  assert(gate2.status === 401, 'wrong password rejected');
  const gate3 = await req('POST', '/login', 'password=test-only-password');
  assert(gate3.status === 302 && gate3.headers['set-cookie'], 'correct password accepted');
  AUTH_COOKIE = gate3.headers['set-cookie'][0].split(';')[0];
  const gate4 = await req('GET', '/', null, AUTH_COOKIE);
  assert(gate4.status === 200 && gate4.body.includes('師哥沙灘排球'), 'authed page loads');
  assert(gate4.body.includes('btnReadyBig'), 'ready overlay button present in page');
  const loginPageRes = await req('GET', '/login');
  assert(loginPageRes.body.includes('<title>師哥沙灘排球'), 'login page title renamed');
  const wsRefused = await new Promise(res => {
    const w = new WebSocket(`ws://127.0.0.1:${PORT}`);
    w.on('open', () => { w.close(); res(false); });
    w.on('error', () => res(true));
  });
  assert(wsRefused, 'unauthenticated WS refused');
  console.log('ok - password gate (redirect/wrong/correct/page/ws)');
  let checks = 0;
  const ok = (c, msg) => { checks++; assert(c, msg); console.log('ok', checks, '-', msg); };

  // room not found
  const probe = new Client('probe'); await probe.connect();
  probe.send({ t: 'join', code: '999999', name: 'x' });
  const nf = await probe.waitFor(m => m.t === 'error');
  ok(nf.code === 'roomNotFound', '加入不存在房間回 roomNotFound');
  probe.close();

  // 20 matches, winScore=1 for speed; verify sync consistency each time
  let syncOk = 0;
  for (let i = 0; i < 20; i++) {
    const a = new Client('A' + i), b = new Client('B' + i);
    await a.connect(); await b.connect();
    a.send({ t: 'create', name: '甲', settings: { winScore: 1, fps: 30 } });
    const joined = await a.waitFor(m => m.t === 'joined');
    b.send({ t: 'join', code: joined.code, name: '乙' });
    const jb = await b.waitFor(m => m.t === 'joined');
    assert.strictEqual(jb.side, 1);
    const { endA, endB } = await playQuickMatch(a, b);
    assert.deepStrictEqual(endA.snap.scores, [0, 1], 'match ' + i + ' score');
    if (JSON.stringify(endA.snap.scores) === JSON.stringify(endB.snap.scores) &&
        endA.snap.ball.x === endB.snap.ball.x && endA.snap.ball.y === endB.snap.ball.y &&
        JSON.stringify(endA.d) === JSON.stringify(endB.d)) syncOk++;
    a.close(); b.close(); await sleep(30);
  }
  ok(syncOk === 20, `20 場連線雙客戶端完成，比分/球位/hash 兩端一致 ${syncOk}/20`);

  // room full + spectator
  {
    const a = new Client('fa'), b = new Client('fb'), c = new Client('fc'), d = new Client('fd');
    await Promise.all([a.connect(), b.connect(), c.connect(), d.connect()]);
    a.send({ t: 'create', name: '甲', settings: { winScore: 5, fps: 25 } });
    const j = await a.waitFor(m => m.t === 'joined');
    b.send({ t: 'join', code: j.code, name: '乙' }); await b.waitFor(m => m.t === 'joined');
    c.send({ t: 'join', code: j.code, name: '丙' });
    const full = await c.waitFor(m => m.t === 'error');
    ok(full.code === 'roomFull', '房滿回 roomFull');
    d.send({ t: 'join', code: j.code, name: '丁', spectate: true });
    const spec = await d.waitFor(m => m.t === 'joined');
    ok(spec.spectator === true && spec.side === -1, '第3人可觀戰加入');
    [a, b, c, d].forEach(x => x.close());
  }

  // quick match pairing
  {
    const a = new Client('qa'), b = new Client('qb');
    await a.connect(); await b.connect();
    a.send({ t: 'quick', name: '甲', settings: { winScore: 1, fps: 30 } });
    await a.waitFor(m => m.t === 'queued');
    b.send({ t: 'quick', name: '乙', settings: { winScore: 1, fps: 30 } });
    const ja = await a.waitFor(m => m.t === 'joined');
    const jb = await b.waitFor(m => m.t === 'joined');
    ok(ja.code === jb.code && ja.side === 0 && jb.side === 1, '快速配對配成同一房 1P/2P');
    const { endA } = await playQuickMatch(a, b);
    ok(endA.snap.scores[1] === 1, '快速配對場可打完');
    a.close(); b.close();
  }

  // V3.6 quick-match ready flow: matched -> one ready (no start) -> both ready (start)
  {
    const a = new Client('rqa'), b = new Client('rqb');
    await a.connect(); await b.connect();
    a.send({ t: 'quick', name: '甲', settings: { winScore: 1, fps: 30 } });
    await a.waitFor(m => m.t === 'queued');
    b.send({ t: 'quick', name: '乙', settings: { winScore: 1, fps: 30 } });
    const ma = await a.waitFor(m => m.t === 'matched');
    const mb = await b.waitFor(m => m.t === 'matched');
    ok(ma.code === mb.code && ma.room.players.every(p => p && !p.ready), '快速配對成功雙方收到 matched＋房間狀態');
    a.msgs = a.msgs.filter(m => m.t !== 'start');
    a.send({ t: 'ready', ready: true });
    const roomB = await b.waitFor(m => m.t === 'room' && m.room.players[0] && m.room.players[0].ready);
    ok(roomB.room.players[1].ready === false, '一方按準備，對手看得到已準備狀態');
    await sleep(300);
    ok(!a.msgs.some(m => m.t === 'start'), '只有一方準備不開局');
    b.send({ t: 'ready', ready: true });
    await a.waitFor(m => m.t === 'start'); await b.waitFor(m => m.t === 'start');
    ok(true, '雙方都按準備才開局');
    a.close(); b.close(); await sleep(30);
  }

  // V3.6 opponent leaves lobby -> notified, can re-queue and match again
  {
    const a = new Client('lqa'), b = new Client('lqb'), c = new Client('lqc');
    await a.connect(); await b.connect(); await c.connect();
    a.send({ t: 'quick', name: '甲', settings: { winScore: 1, fps: 30 } });
    await a.waitFor(m => m.t === 'queued');
    b.send({ t: 'quick', name: '乙', settings: { winScore: 1, fps: 30 } });
    await b.waitFor(m => m.t === 'matched');
    a.send({ t: 'leave' });
    await b.waitFor(m => m.t === 'opponentLeftLobby');
    ok(true, '對手開局前離開，另一方收到 opponentLeftLobby');
    b.send({ t: 'leave' });
    b.msgs = b.msgs.filter(m => m.t !== 'matched' && m.t !== 'queued');
    b.send({ t: 'quick', name: '乙', settings: { winScore: 1, fps: 30 } });
    await b.waitFor(m => m.t === 'queued');
    c.send({ t: 'quick', name: '丙', settings: { winScore: 1, fps: 30 } });
    await b.waitFor(m => m.t === 'matched'); await c.waitFor(m => m.t === 'matched');
    ok(true, '對手離開後可重新配對成功');
    a.close(); b.close(); c.close(); await sleep(30);
  }

  // V3.6 queue timeout + ready timeout
  {
    const a = new Client('tqa');
    await a.connect();
    a.send({ t: 'quick', name: '甲', settings: { winScore: 1, fps: 30 } });
    await a.waitFor(m => m.t === 'queued');
    await a.waitFor(m => m.t === 'queueTimeout', 6000);
    ok(true, '快速配對逾時收到 queueTimeout');
    a.close();
    const x = new Client('tra'), y = new Client('trb');
    await x.connect(); await y.connect();
    x.send({ t: 'create', name: '甲', settings: { winScore: 1, fps: 30 } });
    const jx = await x.waitFor(m => m.t === 'joined');
    y.send({ t: 'join', code: jx.code, name: '乙' });
    await y.waitFor(m => m.t === 'joined');
    x.send({ t: 'ready', ready: true });
    await x.waitFor(m => m.t === 'readyTimeout', 6000);
    const roomAfter = await y.waitFor(m => m.t === 'room' && m.room.players.every(p => p && !p.ready));
    ok(!!roomAfter, '準備逾時收到 readyTimeout 且準備狀態重置');
    x.close(); y.close(); await sleep(30);
  }

  // 10 reconnects preserving state
  {
    let reconOk = 0;
    for (let i = 0; i < 10; i++) {
      const a = new Client('ra' + i); let b = new Client('rb' + i);
      await a.connect(); await b.connect();
      a.send({ t: 'create', name: '甲', settings: { winScore: 15, fps: 30 } });
      const ja = await a.waitFor(m => m.t === 'joined');
      b.send({ t: 'join', code: ja.code, name: '乙' });
      const jb = await b.waitFor(m => m.t === 'joined');
      a.send({ t: 'ready', ready: true }); b.send({ t: 'ready', ready: true });
      await a.waitFor(m => m.t === 'start');
      await sleep(700); // let game advance
      const before = a.lastSnap();
      b.close();
      await a.waitFor(m => m.t === 'opponentLeft');
      await sleep(300);
      b = new Client('rb2-' + i); await b.connect();
      b.send({ t: 'reconnect', code: ja.code, token: jb.token });
      const re = await b.waitFor(m => m.t === 'rejoined');
      const after = await a.waitFor(m => m.t === 'opponentBack');
      assert(re.snap && before, 'snapshot preserved');
      assert.deepStrictEqual(re.snap.scores, before.snap.scores, 'scores preserved');
      assert(re.snap.frame >= before.snap.frame - 2, 'frame preserved');
      reconOk++;
      a.close(); b.close(); await sleep(30);
    }
    ok(reconOk === 10, `10 次斷線重連成功且局勢保留 ${reconOk}/10`);
  }

  // 10 rematches in one room (both must agree)
  {
    const a = new Client('ma'), b = new Client('mb');
    await a.connect(); await b.connect();
    a.send({ t: 'create', name: '甲', settings: { winScore: 1, fps: 30 } });
    const ja = await a.waitFor(m => m.t === 'joined');
    b.send({ t: 'join', code: ja.code, name: '乙' }); await b.waitFor(m => m.t === 'joined');
    let rematches = 0;
    for (let i = 0; i < 10; i++) {
      a.msgs = a.msgs.filter(m => m.t !== 'snap' && m.t !== 'start');
      b.msgs = b.msgs.filter(m => m.t !== 'snap' && m.t !== 'start');
      if (i === 0) {
        const { endA } = await playQuickMatch(a, b);
        assert.strictEqual(endA.snap.phase, 'ended');
      }
      // only A agrees -> must NOT restart
      a.msgs = a.msgs.filter(m => m.t !== 'start');
      a.send({ t: 'rematch', agree: true });
      await sleep(250);
      assert(!a.msgs.some(m => m.t === 'start'), 'single agree must not restart');
      b.send({ t: 'rematch', agree: true });
      await a.waitFor(m => m.t === 'start');
      a.send({ t: 'input', x: 1, y: 0, p: 0 });
      const skip = setInterval(() => a.send({ t: 'input', x: 1, y: 0, p: 1 }), 400);
      const end = await a.waitFor(m => m.t === 'snap' && m.snap.phase === 'ended', 30000);
      clearInterval(skip);
      assert.deepStrictEqual(end.snap.scores, [0, 1]);
      rematches++;
    }
    ok(rematches === 10, `10 次重開局（重賽需雙方同意，單方同意不重開）${rematches}/10`);
    a.close(); b.close();
  }

  console.log(`\nonline.test.js: ${checks} checks passed`);
  server.kill();
  process.exit(0);
})().catch(e => { console.error('FAIL', e); server.kill(); process.exit(1); });
