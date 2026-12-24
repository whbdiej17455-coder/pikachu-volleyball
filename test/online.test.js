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
    host.send(JSON.stringify({ type: 'create', name: '房主', char: 'helmet' }));
    const joined = await waitFor(host, 'joined');
    ok(joined && joined.room.code.length === 6, '建立房間取得 6 位代碼 ' + (joined && joined.room.code));
    const code = joined.room.code;
    const STYLES = ['helmet', 'monkey', 'scared', 'banana', 'shirt', 'vest', 'hero', 'sailor', 'rabbit', 'round'];
    const guests = [];
    for (let i = 1; i < 10; i++) {
      const c = await client();
      c.send(JSON.stringify({ type: 'join', code, name: '玩家' + (i + 1), char: STYLES[i] }));
      const j = await waitFor(c, 'joined');
      if (!j) ok(false, '玩家' + (i + 1) + ' 加入');
      guests.push(c);
    }
    ok(guests.length === 9, '共 10 人加入房間');
    // 第 11 人
    const eleventh = await client();
    eleventh.send(JSON.stringify({ type: 'join', code, name: '第十一人', char: 'muscle' }));
    const err = await waitFor(eleventh, 'error');
    ok(err && /已滿（最多10人）/.test(err.message), '第 11 人被拒絕：' + (err && err.message));
    eleventh.close();
    // 不存在的房間
    const lost = await client();
    lost.send(JSON.stringify({ type: 'join', code: 'ZZZZZZ', name: '迷路', char: 'pixel' }));
    const err2 = await waitFor(lost, 'error');
    ok(err2 && /不存在/.test(err2.message), '房間不存在提示');
    lost.close();
    // 選人物同步：東和像素已移除，改選 pixel 必須被擋下（維持師哥）
    host.send(JSON.stringify({ type: 'char', char: 'pixel' }));
    await sleep(300);
    let roomMsgs = guests[0].msgs.filter(m => m.type === 'room');
    let lastRoom = roomMsgs[roomMsgs.length - 1].room;
    ok(lastRoom.players[0].char === 'helmet',
      '東和像素已移除：改選 pixel 被擋下、維持經典人物');
    ok(new Set(lastRoom.players.map(p => p.char)).size === 10,
      '10 人不同造型：' + lastRoom.players.map(p => p.char).join('/'));
    host.send(JSON.stringify({ type: 'char', char: 'hacker' }));
    guests[1].send(JSON.stringify({ type: 'char', char: 12345 }));
    await sleep(300);
    roomMsgs = guests[0].msgs.filter(m => m.type === 'room');
    lastRoom = roomMsgs[roomMsgs.length - 1].room;
    ok(lastRoom.players[0].char === 'helmet' && lastRoom.players[2].char === 'scared',
      '非法造型擋下（字串/數字皆不生效）');
    // 準備 + 房主開始
    for (const c of [host, ...guests]) c.send(JSON.stringify({ type: 'ready', ready: true }));
    await sleep(200);
    host.send(JSON.stringify({ type: 'start' }));
    const started = await waitFor(host, 'started');
    ok(!!started, '房主開始遊戲');
    ok(started && new Set(started.room.players.map(p => p.char)).size === 10,
      '開始時 10 人造型不同：' + (started && started.room.players.map(p => p.char).join('/')));
    host.send(JSON.stringify({ type: 'char', char: 'banana' })); // 比賽中不可改
    await sleep(300);
    // 輸入 + 快照
    const iv = setInterval(() => {
      [host, ...guests].forEach((c, i) => c.send(JSON.stringify({ type: 'input', left: i % 2 === 0, right: i % 2 === 1, seq: Date.now() })));
    }, 50);
    await sleep(2500);
    clearInterval(iv);
    const snaps = [host, ...guests].map(c => c.msgs.filter(m => m.type === 'snapshot'));
    ok(snaps.every(s => s.length >= 10), '10 位玩家都收到伺服器快照（各 ' + snaps.map(s => s.length).join('/') + ' 份）');
    const last = snaps.map(s => s[s.length - 1].snap);
    ok(last.every(s => s.players.length === 10), '快照含 10 名玩家');
    ok(last[0].players[0].char === 'helmet' && new Set(last[0].players.map(p => p.char)).size === 10,
      '比賽中改造型被擋下、快照 10 人造型同步：' + last[0].players.map(p => p.char).join('/'));
    // 同一 tick 平台配置一致（取 host 最新 tick，在其他人訊息中找同 tick）
    const tick = last[0].tick;
    const sameTick = snaps.map(s => s.map(x => x.snap).find(x => x.tick === tick));
    const hash = s => s ? JSON.stringify(s.platforms.map(p => [p.id, p.type, p.x, p.w])) : 'none';
    ok(sameTick.every(s => hash(s) === hash(sameTick[0])), '同 tick 十人平台配置完全一致 tick=' + tick);
    [host, ...guests].forEach(c => c.close());
    // 房間密碼：簡單 4 位數字（選填）；錯誤擋下、正確加入、格式錯誤提示
    const pwHost = await client();
    pwHost.send(JSON.stringify({ type: 'create', name: '密碼房主', char: 'helmet', roomPassword: '1234' }));
    const pwJoined = await waitFor(pwHost, 'joined');
    ok(pwJoined && pwJoined.room.hasPassword === true, '建房設 4 碼房間密碼、房間標示 hasPassword');
    const pwCode = pwJoined.room.code;
    const wrong = await client();
    wrong.send(JSON.stringify({ type: 'join', code: pwCode, name: '錯密碼', char: 'banana', roomPassword: '9999' }));
    const werr = await waitFor(wrong, 'error');
    ok(werr && /房間密碼錯誤/.test(werr.message), '錯誤房間密碼被擋下：' + (werr && werr.message));
    wrong.close();
    const noPw = await client();
    noPw.send(JSON.stringify({ type: 'join', code: pwCode, name: '沒密碼', char: 'banana' }));
    const nerr = await waitFor(noPw, 'error');
    ok(nerr && /需要 4 位數字密碼/.test(nerr.message), '未填房間密碼提示：' + (nerr && nerr.message));
    noPw.close();
    const right = await client();
    right.send(JSON.stringify({ type: 'join', code: pwCode, name: '對密碼', char: 'banana', roomPassword: '1234' }));
    const rjoined = await waitFor(right, 'joined');
    ok(!!rjoined, '正確 4 碼密碼加入房間');
    right.close(); pwHost.close();
    const badFmt = await client();
    badFmt.send(JSON.stringify({ type: 'create', name: '格式錯', char: 'helmet', roomPassword: '12a' }));
    const berr = await waitFor(badFmt, 'error');
    ok(berr && /4 位數字/.test(berr.message), '非數字/不足 4 碼建房被擋下：' + (berr && berr.message));
    badFmt.close();
  } finally {
    srv.kill();
  }
  console.log(`\nonline.test: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
