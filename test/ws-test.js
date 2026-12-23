// 雙客戶端連線實測：開房、加入、同步、得分、斷線、單人模式、房滿
const { spawn } = require('child_process');
const WebSocket = require('ws');
const PORT = 3457;
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`);
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function client() {
  const ws = new WebSocket(`ws://localhost:${PORT}`);
  ws.msgs = []; ws.lastState = null; ws.waiters = [];
  ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    ws.msgs.push(m);
    if (m.t === 'state') ws.lastState = m;
    ws.waiters = ws.waiters.filter(w => !w(m));
  });
  ws.waitFor = (pred, timeout = 6000) => new Promise((resolve, reject) => {
    const found = ws.msgs.find(pred);
    if (found) return resolve(found);
    const to = setTimeout(() => reject(new Error('waitFor timeout')), timeout);
    ws.waiters.push((m) => { if (pred(m)) { clearTimeout(to); resolve(m); return true; } return false; });
  });
  ws.sendObj = (o) => ws.send(JSON.stringify(o));
  return new Promise(res => ws.on('open', () => res(ws)));
}

(async () => {
  const srv = spawn('node', ['server.js'], { cwd: __dirname + '/..', env: { ...process.env, PORT }, stdio: 'pipe' });
  let srvLog = '';
  srv.stdout.on('data', d => srvLog += d);
  await sleep(700);
  try {
    // 首頁載入
    const home = await (await fetch(`http://localhost:${PORT}/`)).text();
    check('首頁載入', home.includes('皮卡丘打排球'), `HTTP 200, ${home.length} bytes`);
    const appjs = await fetch(`http://localhost:${PORT}/app.js`);
    check('app.js 載入', appjs.status === 200);

    // 開房 + 加入
    const a = await client(); a.sendObj({ t: 'create' });
    const ja = await a.waitFor(m => m.t === 'joined');
    check('1P 建立房間', ja.slot === 0 && /^[A-Z0-9]{4}$/.test(ja.code), `房號 ${ja.code}`);

    const b = await client(); b.sendObj({ t: 'join', code: ja.code });
    const jb = await b.waitFor(m => m.t === 'joined');
    check('2P 以房號加入', jb.slot === 1 && jb.code === ja.code);
    await a.waitFor(m => m.t === 'opponent-joined');
    check('1P 收到對手加入通知', true);

    // 房滿
    const c = await client(); c.sendObj({ t: 'join', code: ja.code });
    const ec = await c.waitFor(m => m.t === 'error');
    check('第三人加入被拒（房滿）', /已滿/.test(ec.message), ec.message);
    c.close();
    // 錯房號
    const d = await client(); d.sendObj({ t: 'join', code: 'ZZZZ' });
    const ed = await d.waitFor(m => m.t === 'error');
    check('錯房號提示', /找不到/.test(ed.message), ed.message);
    d.close();

    // 雙方送操作，驗證狀態一致 + 角色有移動
    await sleep(300);
    const before = JSON.stringify(a.lastState && a.lastState.players);
    a.sendObj({ t: 'input', right: true, jump: false, hit: true });
    b.sendObj({ t: 'input', left: true, jump: true, hit: true });
    await sleep(600);
    a.sendObj({ t: 'input', right: false, jump: false, hit: false });
    b.sendObj({ t: 'input', left: false, jump: false, hit: false });
    await sleep(120);
    const sa = a.lastState, sb = b.lastState;
    check('雙方收到狀態廣播', !!sa && !!sb, `phase=${sa && sa.phase}`);
    check('雙方狀態一致（比分/球/角色）',
      JSON.stringify(sa.score) === JSON.stringify(sb.score) &&
      Math.abs(sa.ball.x - sb.ball.x) < 30 &&
      Math.abs(sa.players[0].x - sb.players[0].x) < 30,
      `score=${sa.score} ball=(${sa.ball.x},${sa.ball.y})`);
    check('角色有依輸入移動', before !== JSON.stringify(sa.players),
      `P1 x=${sa.players[0].x} P2 x=${sa.players[1].x}`);

    // 等球落地得分（雙方都不動，發球自動或落地，最多等 25 秒）
    let scored = false;
    const t0 = Date.now();
    while (Date.now() - t0 < 25000) {
      // 發球方按擊球確保開球
      const st = a.lastState;
      if (st && st.phase === 'serve') {
        (st.server === 0 ? a : b).sendObj({ t: 'input', hit: true });
        await sleep(150);
        (st.server === 0 ? a : b).sendObj({ t: 'input', hit: false });
      }
      if (st && (st.score[0] + st.score[1]) > 0) { scored = true; break; }
      await sleep(250);
    }
    check('球落地比分變化', scored, `score=${a.lastState.score}（${((Date.now() - t0) / 1000).toFixed(1)}s）`);
    check('得分後雙方比分仍一致', JSON.stringify(a.lastState.score) === JSON.stringify(b.lastState.score));

    // 暫停/恢復
    a.sendObj({ t: 'pause' }); await sleep(200);
    check('暫停生效', a.lastState.paused === true);
    a.sendObj({ t: 'pause' }); await sleep(200);
    check('恢復生效', a.lastState.paused === false);

    // 斷線處理
    b.close();
    await a.waitFor(m => m.t === 'opponent-left');
    check('對手斷線通知', true);
    await sleep(200);
    check('斷線後回到等待狀態', a.lastState.phase === 'waiting' || a.lastState.players[1].connected === false,
      `phase=${a.lastState.phase} p2connected=${a.lastState.players[1].connected}`);
    a.close();

    // 單人模式
    const s = await client(); s.sendObj({ t: 'single' });
    const js = await s.waitFor(m => m.t === 'joined');
    await sleep(400);
    check('單人打電腦模式', js.mode === 'single' && s.lastState.players[1].isAI === true && s.lastState.phase !== 'waiting',
      `phase=${s.lastState.phase}`);
    s.close();
  } catch (e) {
    check('測試流程', false, e.message);
  } finally {
    srv.kill();
  }
  const failed = results.filter(r => !r.ok);
  console.log(`\n結果：${results.length - failed.length}/${results.length} 通過`);
  process.exit(failed.length ? 1 : 0);
})();
