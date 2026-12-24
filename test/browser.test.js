// 實際瀏覽器測試（headless Chromium + Playwright，自動化模擬操作，非真人）
const { spawn } = require('child_process');
const { chromium } = require('playwright-core');
const PORT = 34568;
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
    ok((await page.$eval('h1', e => e.textContent)).includes('東和下樓梯'), '登入後大廳顯示');
    // 選人物：7 款卡片、點香蕉狗、localStorage 記住
    const cardCount = await page.$$eval('#chars button', els => els.length);
    ok(cardCount === 15, '大廳選人物 15 款卡片（師哥/東和像素已移除、新 9 款加入）');
    await page.click('#chars button[data-char="banana"]');
    await sleep(200);
    const saved = await page.evaluate(() => localStorage.getItem('dh_char'));
    const selName = await page.$eval('#chars button.sel', e => e.dataset.char);
    ok(saved === 'banana' && selName === 'banana', '選香蕉狗並記住（localStorage=' + saved + '）');
    await page.screenshot({ path: __dirname + '/../screenshots/01-lobby.png' });
    // 舊選擇為東和像素 -> 自動 fallback 師哥；房間密碼輸入只留 4 位數字
    await page.evaluate(() => localStorage.setItem('dh_char', 'pixel'));
    await page.reload({ waitUntil: 'networkidle' });
    await sleep(300);
    const fbChar = await page.evaluate(() => localStorage.getItem('dh_char'));
    const fbSel = await page.$eval('#chars button.sel', e => e.dataset.char);
    ok(fbChar === 'classic' && fbSel === 'classic', '舊像素選擇自動 fallback 經典人物（localStorage=' + fbChar + '）');
    await page.fill('#createPw', '12a345');
    const pwVal = await page.$eval('#createPw', e => e.value);
    ok(pwVal === '1234', '房間密碼輸入自動過濾為 4 位數字：' + pwVal);
    await page.fill('#createPw', '');
    await page.click('#chars button[data-char="banana"]'); await sleep(200);
    // 房間準備畫面選人物：建房→名單顯示造型→改選同步
    await page.click('#btnCreate');
    await sleep(600);
    const seatText = await page.$eval('#seats', e => e.textContent);
    ok(seatText.includes('香蕉狗'), '房間名單標示造型：' + seatText.trim().slice(0, 40));
    await page.click('#roomChars button[data-char="helmet"]');
    await sleep(500);
    const seatText2 = await page.$eval('#seats', e => e.textContent);
    ok(seatText2.includes('安全帽哥'), '房間改選人物即時同步名單');
    await page.screenshot({ path: __dirname + '/../screenshots/08-room-char.png' });
    await page.click('#btnLeaveRoom');
    await sleep(300);
    // 頁內 autotest
    await page.goto(`http://127.0.0.1:${PORT}/?autotest=1`, { waitUntil: 'networkidle' });
    const at = await page.$eval('#autotest-result', e => e.textContent);
    ok(at.includes('AUTOTEST PASS'), '頁內引擎 autotest：' + at);
    // demo 局（AI 同場）截圖 + 鍵盤操作
    await page.goto(`http://127.0.0.1:${PORT}/?demo=1&char=banana`, { waitUntil: 'networkidle' });
    await sleep(2500);
    await page.keyboard.down('ArrowLeft'); await sleep(600); await page.keyboard.up('ArrowLeft');
    await page.keyboard.down('d'); await sleep(600); await page.keyboard.up('d');
    const hud = await page.$eval('#hudFloor', e => e.textContent);
    const players = await page.$$eval('#playersHud .ph', els => els.map(e => e.textContent));
    ok(/B\d+/.test(hud), '遊戲進行中 HUD 樓層 ' + hud);
    ok(players.length === 4, '單人+3AI 同場 HUD 4 人：' + players.join(' / '));
    await page.screenshot({ path: __dirname + '/../screenshots/02-gameplay.png' });
    const demoChars = await page.evaluate(() => window.DHDebug.game().players.map(p => p.char));
    ok(demoChars[0] === 'banana' && new Set(demoChars).size === demoChars.length,
      'demo 局玩家香蕉狗+AI 不同造型：' + demoChars.join('/'));
    // Esc 暫停
    await page.keyboard.press('Escape'); await sleep(300);
    const paused = await page.$eval('#overlay', e => e.style.display);
    ok(paused === 'flex', 'Esc 開啟暫停選單');
    await page.screenshot({ path: __dirname + '/../screenshots/03-pause.png' });
    await page.keyboard.press('Escape'); await sleep(200);
    // 死亡動作 + 結算失敗/勝利姿勢
    await page.evaluate(() => window.DHDebug.killPlayer(0));
    await sleep(500);
    await page.screenshot({ path: __dirname + '/../screenshots/06-death.png' });
    await page.evaluate(() => window.DHDebug.endGame());
    await sleep(600);
    const resultHtml = await page.$eval('#overlayCard', e => e.innerHTML);
    ok(resultHtml.includes('結算') && /assets\/chars\/banana\/(win|lose)\.png/.test(resultHtml)
      && resultHtml.includes('/win.png') && resultHtml.includes('/lose.png'),
      '結算顯示勝利+失敗姿勢圖（每人依名次）');
    await page.screenshot({ path: __dirname + '/../screenshots/07-result-lose.png' });
    // 動畫測試頁
    await page.goto(`http://127.0.0.1:${PORT}/anim-test.html`, { waitUntil: 'networkidle' });
    await sleep(800);
    const info = await page.$eval('#info', e => e.textContent);
    ok(info.includes('格'), '動畫測試頁運作：' + info);
    await page.click('#chars button[data-char="banana"]');
    await sleep(400);
    const info2 = await page.$eval('#info', e => e.textContent);
    ok(info2.includes('香蕉狗'), '動畫測試頁可切換大頭造型：' + info2);
    const pixelBtn = await page.$('#chars button[data-char="pixel"]');
    ok(!pixelBtn, '動畫測試頁無東和像素選項');
    await page.setViewportSize({ width: 1100, height: 900 });
    await sleep(400);
    await page.screenshot({ path: __dirname + '/../screenshots/04-anim-test.png' });
    // 手機尺寸大廳
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle' });
    await page.screenshot({ path: __dirname + '/../screenshots/05-mobile-lobby.png' });
    ok(errors.length === 0, '瀏覽器無 JS 錯誤' + (errors.length ? '：' + errors.join(';') : ''));
  } finally {
    if (browser) await browser.close();
    srv.kill();
  }
  console.log(`\nbrowser.test: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
