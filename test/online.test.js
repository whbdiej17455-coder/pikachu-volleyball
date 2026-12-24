// 連線自動化測試（模擬玩家，非真人）：登入/建房/6人加入/第7人拒絕/開始/快照一致
const { spawn } = require('child_process');
const WebSocket = require('ws');
const PORT = 34567;
let pass = 0, fail = 0;
function ok(c, n) { if (c) { pass++; console.log('PASS', n); } else { fail++; console.log('FAIL', n); } }
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  const srv = spawn('node', ['server.js'], { cwd: __dirname + '/..', env: { ...process.env, PORT, SITE_PASSWORD: 'test-pw' }, stdio: 'pipe' });
  try {
    await sleep(700);
    // 未登入看得到登入頁
    let res = await fetch(`http://127.0.0.1:${PORT}/`);
    let body = await res.text();
    ok(body.includes('入口密碼'), '未登入顯示入口密碼頁');
    // 登入
    res = await fetch(`http://127.0.0.1:${PORT}/login`, { method: 'POST', body: new URLSearchParams({ password: 'test-pw' }), redirect: 'manual' });
    const cookie = (res.headers.get('set-cookie') || '').split(';')[0];
    ok(res.status === 302 && cookie.startsWith('dh_session='), '密碼登入取得 session');
    res = await fetch(`http://127.0.0.1:${PORT}/`, { headers: { cookie } });
    body = await res.text();
    ok(body.includes('東和下樓梯') && body.includes('建立多人房間'), '登入後大廳載入');

    function client() {
      return new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${PORT}`, { headers: { cookie } });
        ws.msgs = [];
        ws.on('message', d => ws.msgs.push(JSON.parse(d)));
        ws.on('open', () => resolve(ws));
        ws.on('error', reject);
      });
    }
    const waitFor = async (ws, type, timeout = 4000) => {
      const t0 = Date.now();
      while (Date.now() - t0 < timeout) {
        const m = ws.msgs.find(m => m.type === type);
        if (m) return m;
        await sleep(30);
      }
      return null;
    };
    const host = await client();
    host.send(JSON.stringify({ type: 'create', name: '房主', char: 'shige' }));
    const joined = await waitFor(host, 'joined');
    ok(joined && joined.room.code.length === 6, '建立房間取得 6 位代碼 ' + (joined && joined.room.code));
    const code = joined.room.code;
    const STYLES = ['shige', 'helmet', 'monkey', 'scared', 'banana', 'shirt'];
    const guests = [];
    for (let i = 1; i < 6; i++) {
      const c = await client();
      c.send(JSON.stringify({ type: 'join', code, name: '玩家' + (i + 1), char: STYLES[i] }));
      const j = await waitFor(c, 'joined');
      if (!j) ok(false, '玩家' + (i + 1) + ' 加入');
      guests.push(c);
    }
    ok(guests.length === 5, '共 6 人加入房間');
    // 第 7 人
    const seventh = await client();
    seventh.send(JSON.stringify({ type: 'join', code, name: '第七人', char: 'pixel' }));
    const err = await waitFor(seventh, 'error');
    ok(err && /已滿/.test(err.message), '第 7 人被拒絕：' + (err && err.message));
    seventh.close();
    // 不存在的房間
    const lost = await client();
    lost.send(JSON.stringify({ type: 'join', code: 'ZZZZZZ', name: '迷路', char: 'pixel' }));
    const err2 = await waitFor(lost, 'error');
    ok(err2 && /不存在/.test(err2.message), '房間不存在提示');
    lost.close();
    // 選人物同步：房主改選像素款，全房收到；非法造型擋下
    const roomMsgsBefore = guests[0].msgs.filter(m => m.type === 'room').length;
    host.send(JSON.stringify({ type: 'char', char: 'pixel' }));
    await sleep(300);
    let roomMsgs = guests[0].msgs.filter(m => m.type === 'room');
    let lastRoom = roomMsgs[roomMsgs.length - 1].room;
    ok(roomMsgs.length > roomMsgsBefore && lastRoom.players[0].char === 'pixel',
      '房間改選人物同步全房（房主→像素款）');
    ok(new Set(lastRoom.players.map(p => p.char)).size === 6,
      '6 人不同造型：' + lastRoom.players.map(p => p.char).join('/'));
    host.send(JSON.stringify({ type: 'char', char: 'hacker' }));
    guests[1].send(JSON.stringify({ type: 'char', char: 12345 }));
    await sleep(300);
    roomMsgs = guests[0].msgs.filter(m => m.type === 'room');
    lastRoom = roomMsgs[roomMsgs.length - 1].room;
    ok(lastRoom.players[0].char === 'pixel' && lastRoom.players[2].char === 'monkey',
      '非法造型擋下（字串/數字皆不生效）');
    host.send(JSON.stringify({ type: 'char', char: 'shige' })); // 改回師哥，6 人維持不同造型
    await sleep(200);
    // 準備 + 房主開始
    for (const c of [host, ...guests]) c.send(JSON.stringify({ type: 'ready', ready: true }));
    await sleep(200);
    host.send(JSON.stringify({ type: 'start' }));
    const started = await waitFor(host, 'started');
    ok(!!started, '房主開始遊戲');
    ok(started && new Set(started.room.players.map(p => p.char)).size === 6,
      '開始時 6 人造型不同：' + (started && started.room.players.map(p => p.char).join('/')));
    host.send(JSON.stringify({ type: 'char', char: 'banana' })); // 比賽中不可改
    await sleep(300);
    // 輸入 + 快照
    const iv = setInterval(() => {
      [host, ...guests].forEach((c, i) => c.send(JSON.stringify({ type: 'input', left: i % 2 === 0, right: i % 2 === 1, seq: Date.now() })));
    }, 50);
    await sleep(2500);
    clearInterval(iv);
    const snaps = [host, ...guests].map(c => c.msgs.filter(m => m.type === 'snapshot'));
    ok(snaps.every(s => s.length >= 10), '6 位玩家都收到伺服器快照（各 ' + snaps.map(s => s.length).join('/') + ' 份）');
    const last = snaps.map(s => s[s.length - 1].snap);
    ok(last.every(s => s.players.length === 6), '快照含 6 名玩家');
    ok(last[0].players[0].char === 'shige' && new Set(last[0].players.map(p => p.char)).size === 6,
      '比賽中改造型被擋下、快照 6 人造型同步：' + last[0].players.map(p => p.char).join('/'));
    // 同一 tick 平台配置一致（取 host 最新 tick，在其他人訊息中找同 tick）
    const tick = last[0].tick;
    const sameTick = snaps.map(s => s.map(x => x.snap).find(x => x.tick === tick));
    const hash = s => s ? JSON.stringify(s.platforms.map(p => [p.id, p.type, p.x, p.w])) : 'none';
    ok(sameTick.every(s => hash(s) === hash(sameTick[0])), '同 tick 六人平台配置完全一致 tick=' + tick);
    [host, ...guests].forEach(c => c.close());
  } finally {
    srv.kill();
  }
  console.log(`\nonline.test: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
