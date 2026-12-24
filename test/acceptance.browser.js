// 瀏覽器實際驗收（自動化操作，非真人）：新人物進場/失敗動作/Seed/房間密碼/地圖變化
const { spawn } = require('child_process');
const { chromium } = require('playwright-core');
const PORT = 34569;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function ok(c, n) { if (c) { pass++; console.log('PASS', n); } else { fail++; console.log('FAIL', n); } }
async function main() {
  const srv = spawn('node', ['server.js'], { cwd: __dirname + '/..', env: { ...process.env, PORT, SITE_PASSWORD: 'test-pw' }, stdio: 'pipe' });
  let browser;
  try {
    await sleep(700);
    browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const page = await browser.newPage({ viewport: { width: 460, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle' });
    await page.fill('input[name=password]', 'test-pw');
    await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle' }), page.click('button[type=submit]')]);
    const cards = await page.$$eval('#chars button', els => els.map(e => e.dataset.char));
    ok(cards.length === 20 && !cards.includes('pixel') && !cards.includes('shige'), '選人物 20 款且無師哥/東和像素：' + cards.join('/'));
    await page.screenshot({ path: __dirname + '/../screenshots/14-lobby-10chars.png' });
    // 新 4 款逐一選角進場（demo AI 局）+ 失敗動作結算
    for (const id of ['vest', 'hero', 'sailor', 'rabbit', 'round', 'muscle', 'sonka', 'ten', 'patrick', 'xmaspika', 'coolpatrick', 'vestuncle', 'api', 'breadthief']) {
      await page.goto(`http://127.0.0.1:${PORT}/?demo=1&char=${id}&seed=20261224`, { waitUntil: 'networkidle' });
      await sleep(1800);
      const char = await page.evaluate(() => window.DHDebug.game().players[0].char);
      const seedHud = await page.$eval('#hudPing', e => e.textContent);
      ok(char === id && seedHud.includes('20261224'), id + ' 進場且 HUD 顯示 Seed：' + seedHud);
      await page.screenshot({ path: __dirname + `/../screenshots/15-game-${id}.png` });
      await page.evaluate(() => { window.DHDebug.killPlayer(0); });
      await sleep(400);
      await page.screenshot({ path: __dirname + `/../screenshots/16-death-${id}.png` });
    }
    // 重開新 Seed（無 seed 參數兩局不同）
    await page.goto(`http://127.0.0.1:${PORT}/?demo=1&char=helmet`, { waitUntil: 'networkidle' });
    await sleep(800);
    const seed1 = await page.evaluate(() => window.DHDebug.game().seed);
    await page.goto(`http://127.0.0.1:${PORT}/?demo=1&char=helmet`, { waitUntil: 'networkidle' });
    await sleep(800);
    const seed2 = await page.evaluate(() => window.DHDebug.game().seed);
    ok(seed1 !== seed2, '重新開局自動新 Seed：' + seed1 + ' -> ' + seed2);
    // 100 層以上地圖持續生成（頁內引擎 + 安全路線控制器，生命補滿僅為觀察生成）
    const longRun = await page.evaluate(() => {
      const E = window.DHEngine;
      const g = E.createGame({ seed: 987654, players: [{ name: '驗收', char: 'rabbit' }] });
      const pl = g.players[0];
      let deaths = 0;
      for (let t = 0; t < 120000 && g.floor < 105; t++) {
        pl.hp = 12; pl.invincible = 5;
        if (!pl.alive) { deaths++; pl.alive = true; pl.y = 200; pl.vy = 0; g.over = false; }
        // 控制器：對準下方最近安全平台
        let target = null;
        for (const p of g.platforms) if (p.safe && p.y > pl.y + 32 && (!target || p.y < target.y)) target = p;
        const inp = { left: false, right: false };
        if (target) {
          const want = target.x + target.w / 2 - (pl.x + 12);
          if (pl.standing != null && Math.abs(want) < 20) inp.right = pl.x + 12 < target.x + target.w / 2;
          else if (want < -6) inp.left = true; else if (want > 6) inp.right = true;
        }
        E.step(g, [inp]);
      }
      return { floor: g.floor, deaths, platforms: g.platforms.length, stats: g._gen.stats };
    });
    ok(longRun.floor >= 105, '地圖持續生成至 B' + longRun.floor + '（控制器死亡 ' + longRun.deaths + ' 次、生成統計 ' + JSON.stringify(longRun.stats) + '）');
    // 流暢度：demo 局量測 FPS 與掉幀（headless 模擬，非真機）
    await page.goto(`http://127.0.0.1:${PORT}/?demo=1&char=helmet&seed=777`, { waitUntil: 'networkidle' });
    await sleep(1000);
    const fpsStat = await page.evaluate(() => new Promise(res => {
      let frames = 0, long = 0, last = performance.now(); const t0 = last;
      function f(ts) { frames++; if (ts - last > 25) long++; last = ts;
        if (ts - t0 < 3000) requestAnimationFrame(f);
        else res({ fps: Math.round(frames / ((ts - t0) / 1000)), longFrames: long, frames }); }
      requestAnimationFrame(f);
    }));
    ok(fpsStat.fps >= 50, '流暢度 FPS=' + fpsStat.fps + '（3 秒 ' + fpsStat.frames + ' 幀、>25ms 掉幀 ' + fpsStat.longFrames + '，headless 模擬）');
    // 房間 4 碼密碼 UI：建房設密碼 -> 房間顯示已設密碼
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle' });
    await page.fill('#createPw', '1234');
    await page.click('#btnCreate');
    await sleep(700);
    const pwState = await page.$eval('#roomPwState', e => e.textContent);
    ok(pwState.includes('4 位數字密碼'), '建房設 4 碼密碼後房間標示：' + pwState);
    await page.screenshot({ path: __dirname + '/../screenshots/17-room-password.png' });
    ok(errors.length === 0, '瀏覽器無 JS 錯誤' + (errors.length ? '：' + errors.join(';') : ''));
  } finally {
    if (browser) await browser.close();
    srv.kill();
  }
  console.log(`\nacceptance.browser: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
