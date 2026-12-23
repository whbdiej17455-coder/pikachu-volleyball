// V2 專項：快照新欄位、飛撲狀態、跳殺球速、渲染檔案檢查
const { spawn } = require('child_process');
const WebSocket = require('ws');
const fs = require('fs');
const PORT = 3458;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`${ok ? '✅' : '❌'} ${n}${d ? ' — ' + d : ''}`); };

(async () => {
  const html = fs.readFileSync(__dirname + '/../public/index.html', 'utf8');
  const app = fs.readFileSync(__dirname + '/../public/app.js', 'utf8');
  check('畫布 432x304 原版比例', html.includes('width="432" height="304"'));
  check('像素放大 pixelated', html.includes('image-rendering:pixelated'));
  check('合成音效 WebAudio', app.includes('AudioContext') && app.includes('sfx'));
  check('像素精靈圖', app.includes('SPRITE') && app.includes('spriteCanvas'));
  check('靜音按鈕', html.includes('btnMute'));

  const srv = spawn('node', ['server.js'], { cwd: __dirname + '/..', env: { ...process.env, PORT }, stdio: 'pipe' });
  await sleep(700);
  try {
    const ws = new WebSocket(`ws://localhost:${PORT}`);
    let st = null;
    ws.on('message', r => { const m = JSON.parse(r); if (m.t === 'state') st = m; });
    await new Promise(r => ws.on('open', r));
    ws.send(JSON.stringify({ t: 'single' }));
    await sleep(500);
    check('快照含 ball.vx/vy', st && typeof st.ball.vx === 'number' && typeof st.ball.vy === 'number');
    check('快照含 hitFlash/diveT/vy', st && 'hitFlash' in st.players[0] && 'diveT' in st.players[0] && 'vy' in st.players[0]);
    check('快照含 lastScorer/rally', st && 'lastScorer' in st && 'rally' in st);

    // 發球後等球遠離，觸發飛撲
    let sawDive = false, sawSpikeSpeed = false, maxBallSpeed = 0;
    const t0 = Date.now();
    while (Date.now() - t0 < 25000 && !(sawDive && sawSpikeSpeed)) {
      if (!st) { await sleep(60); continue; }
      maxBallSpeed = Math.max(maxBallSpeed, Math.abs(st.ball.vx));
      if (Math.abs(st.ball.vx) > 9) sawSpikeSpeed = true;
      if (st.players[0].dive) sawDive = true;
      const p = st.players[0], b = st.ball;
      let inp = {};
      if (st.phase === 'serve' && st.server === 0) inp = { hit: true };
      else if (st.phase === 'play') {
        if (b.x > 600 && !sawDive) inp = { left: true, hit: true };
        else if (p.air && Math.abs(b.x - p.x) < 85 && b.y > p.y - 190) inp = { jump: true, right: true, hit: true };
        else if (!p.air && b.x < 480 && b.vy > 0 && Math.abs(b.x - p.x) < 55 && b.y > p.y - 210 && b.y < p.y - 110) inp = { jump: true, right: true };
        else inp = { right: b.x > p.x + 6, left: b.x < p.x - 6 };
      }
      ws.send(JSON.stringify({ t: 'input', ...inp }));
      await sleep(50);
    }
    check('飛撲狀態有觸發', sawDive);
    check('高速球（殺球/強擊）有出現', sawSpikeSpeed, `max |vx|=${maxBallSpeed.toFixed(1)}`);
    ws.close();
  } catch (e) { check('V2 測試流程', false, e.message); }
  finally { srv.kill(); }
  console.log(`\nV2 結果：${pass}/${pass + fail} 通過`);
  process.exit(fail ? 1 : 0);
})();
