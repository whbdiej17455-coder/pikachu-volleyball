// 引擎自動化測試：物理/平台/生命/生成可通行/刷新率一致性
const Engine = require('../shared/engine.js');
const CFG = require('../shared/config.js');
const Sprites = require('../shared/sprites.js');
const AI = require('../shared/ai.js');
let pass = 0, fail = 0;
function ok(cond, name) { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name); } }
function fresh(players, opts) { return Engine.createGame(Object.assign({ seed: 12345, players: players || [{ name: 'A', char: 'helmet' }] }, opts || {})); }
function placeOn(game, type) {
  // 在玩家正下方放一塊指定平台並讓其落下
  const pl = game.players[0];
  game.platforms = game.platforms.filter(p => p.y > pl.y + 200);
  const p = { id: 900000 + Math.floor(Math.random() * 9999), type, x: pl.x - 20, y: pl.y + CFG.player.h + 30, w: 90, state: 'solid', timer: 0 };
  game.platforms.unshift(p);
  pl.standing = null; pl.vy = 3;
  return p;
}

// 1. 左右移動與牆壁
{
  const g = fresh(); const pl = g.players[0];
  for (let t = 0; t < 120; t++) { pl.hp=12; pl.invincible=5; Engine.step(g, [{ left: true, right: false }]); }
  ok(pl.x <= CFG.world.wall + 1, '左移撞牆停在牆邊 x=' + pl.x);
  for (let t = 0; t < 160; t++) { pl.hp=12; pl.invincible=5; if(!pl.alive){pl.alive=true;pl.y=200;g.over=false;} Engine.step(g, [{ left: false, right: true }]); }
  ok(pl.x >= CFG.world.w - CFG.world.wall - CFG.player.w - 1, '右移撞牆停在牆邊 x=' + pl.x);
}
// 2. 重力下墜與落地站立跟隨平台上升
{
  const g = fresh(); const pl = g.players[0];
  for (let t = 0; t < 90 && pl.standing == null; t++) Engine.step(g, [{}]);
  ok(pl.standing != null, '自然下墜落到平台站立');
  const y0 = pl.y;
  for (let t = 0; t < 30; t++) Engine.step(g, [{}]);
  ok(pl.y < y0, '站立跟隨平台上升 y ' + y0.toFixed(1) + '->' + pl.y.toFixed(1));
}
// 3. 普通平台回血（僅落地、封頂12）
{
  const g = fresh(); const pl = g.players[0]; pl.hp = 8; pl.y = 200;
  placeOn(g, 'normal');
  for (let t = 0; t < 30 && pl.standing == null; t++) Engine.step(g, [{}]);
  ok(pl.hp === 9, '普通平台落地 +1 hp=' + pl.hp);
  for (let t = 0; t < 60; t++) Engine.step(g, [{}]); // 快節奏捲速下站120tick會被推到頂刺，60tick仍足以證明不持續回血
  ok(pl.hp === 9, '站在同一平台不持續回血 hp=' + pl.hp);
}
// 4. 尖刺扣血+無敵冷卻（不逐影格重複扣）
{
  const g = fresh(); const pl = g.players[0]; pl.hp = 12; pl.y = 200;
  placeOn(g, 'spike');
  for (let t = 0; t < 30 && pl.hp === 12; t++) Engine.step(g, [{}]);
  ok(pl.hp === 7, '尖刺平台 -5 hp=' + pl.hp);
  // 無敵期間再踩刺不扣
  pl.y = 200; pl.invincible = 50; placeOn(g, 'spike');
  for (let t = 0; t < 30; t++) Engine.step(g, [{}]);
  ok(pl.hp === 7, '無敵期間踩刺不重複扣血 hp=' + pl.hp);
}
// 5. 彈簧反彈
{
  const g = fresh(); const pl = g.players[0]; pl.y = 250;
  placeOn(g, 'spring');
  let bounced = false;
  for (let t = 0; t < 40; t++) { Engine.step(g, [{}]); if (pl.vy < -5) bounced = true; }
  ok(bounced, '彈簧平台向上彈起 vy 達 ' + CFG.physics.springVy);
  ok(CFG.physics.springVy === -8.7, '彈簧初速調降 -8.7（跳高約71px，不必然撞頂刺）');
}
// 6. 輸送帶位移
for (const [type, dir] of [['convL', -1], ['convR', 1]]) {
  const g = fresh(); const pl = g.players[0]; pl.y = 200;
  placeOn(g, type);
  for (let t = 0; t < 30 && pl.standing == null; t++) Engine.step(g, [{}]);
  const x0 = pl.x;
  for (let t = 0; t < 20; t++) Engine.step(g, [{}]);
  ok(Math.sign(pl.x - x0) === dir, type + ' 輸送帶帶動 dx=' + (pl.x - x0).toFixed(1));
}
// 7. 易碎平台崩塌
{
  const g = fresh(); const pl = g.players[0]; pl.y = 200;
  const p = placeOn(g, 'flip');
  for (let t = 0; t < 30 && pl.standing == null; t++) Engine.step(g, [{}]);
  ok(p.state === 'flipping', '旋轉地板踩踏進入翻轉倒數（原版無易碎）');
  const m2 = Engine.generateMap(1, 200, { difficulty:'hard' });
  ok(!m2.rows.flatMap(r=>r.platforms).some(q=>q.type==='fragile'), '生成不再出現易碎平台');
}
// 8. 頂部尖刺扣血、掉出底部死亡、生命0死亡
{
  const g = fresh(); const pl = g.players[0]; pl.y = 200;
  const p = placeOn(g, 'normal'); p.y = pl.y + CFG.player.h; pl.standing = p.id;
  for (let t = 0; t < 600 && pl.hp === 12 && pl.alive; t++) Engine.step(g, [{}]);
  ok(pl.hp === 7 || !pl.alive, '被平台帶到頂部尖刺 -5 hp=' + pl.hp);
}
{
  const g = fresh(); const pl = g.players[0];
  g.platforms = []; pl.standing = null; pl.y = CFG.world.h - 40; pl.vy = 5;
  for (let t = 0; t < 60 && pl.alive; t++) Engine.step(g, [{}]);
  ok(!pl.alive && pl.deathCause === 'fall', '掉出底部死亡');
}
{
  const g = fresh(); const pl = g.players[0]; pl.hp = 5; pl.y = 200;
  placeOn(g, 'spike');
  for (let t = 0; t < 40 && pl.alive; t++) Engine.step(g, [{}]);
  ok(!pl.alive && pl.hp <= 0, '生命耗盡死亡');
}
// 9. 樓層推進與難度
{
  const g = fresh();
  ok(Engine.difficultyAt(1,'easy').name==='簡單' && Engine.difficultyAt(1,'normal').name==='普通' && Engine.difficultyAt(1,'hard').name==='困難' && Engine.difficultyAt(50,'hard').rise>Engine.difficultyAt(1,'hard').rise && Engine.difficultyAt(1,'hard').rise>Engine.difficultyAt(1,'easy').rise, '原版三難度+樓層漸快');
  const pl = g.players[0]; pl.hp = 12;
  for (let t = 0; t < 3600 && g.floor < 5; t++) { pl.hp = 12; pl.invincible = 10; Engine.step(g, [{}]); if (!pl.alive) break; }
  ok(g.floor >= 3, '樓層隨捲動推進 floor=' + g.floor);
}
// 10. 地圖生成可通行（新版：安全主路線 + 物理模擬驗證 + 多層路徑圖）
{
  let allOk = true, rowsChecked = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const m = Engine.generateMap(seed * 7919, 200, { floor: [1, 20, 45, 75, 120][seed % 5], playerCount: 1 + (seed % 6) });
    const v = Engine.validateMap(m.rows);
    rowsChecked += v.continuous;
    if (!v.ok) allOk = false;
    // 每層恰好一個階梯；特殊列下一列必回復、尖刺不連續（單平台鏈序列約束）
    let lastSpike = -99;
    m.rows.forEach((r, i) => {
      if (r.platforms.length !== 1 || r.safe.type === 'fragile') allOk = false;
      if (i > 0 && ['spike','spring','flip'].includes(m.rows[i-1].safe.type) && !['normal','convL','convR'].includes(r.safe.type)) allOk = false;
      if (r.safe.type === 'spike') { if (i - lastSpike < 7) allOk = false; lastSpike = i; }
    });
  }
  ok(allOk && rowsChecked === 100 * 200, '地圖生成連續模擬驗證（100 Seed x 200 列全通過，檢查 ' + rowsChecked + ' 列）');
  const m = Engine.generateMap(424242, 60, { floor: 90 });
  const v = Engine.validateMap(m.rows, { graph: true });
  ok(v.ok && v.graphPath >= 10, '可達性圖多層路徑 graphPath=' + v.graphPath + ' 列（>=10）');
  // Seed 重現：同 Seed 同地圖、不同 Seed 不同地圖
  const sig = mm => mm.rows.map(r => r.platforms.map(p => p.type + ':' + p.x + ':' + p.w).join(',')).join('|');
  const a1 = Engine.generateMap(777, 80, {}), a2 = Engine.generateMap(777, 80, {}), b1 = Engine.generateMap(778, 80, {});
  ok(sig(a1) === sig(a2) && sig(a1) !== sig(b1), '同 Seed 重現相同地圖、不同 Seed 地圖不同');
  // 變化性：安全平台分佈左/中/右、額外平台與特殊種類存在
  const thirds = [0, 0, 0]; let extras = 0, specials = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const mm = Engine.generateMap(seed * 104729, 200, { floor: 60 });
    for (const r of mm.rows.slice(1)) {
      thirds[Math.min(2, Math.floor((r.safe.x + r.safe.w / 2) / 128))]++;
      extras += r.platforms.length - 1;
      specials += r.platforms.filter(p => p.type !== 'normal').length;
    }
  }
  ok(thirds.every(n => n > 400) && extras === 0 && specials > 500,
    '地圖變化性 左/中/右=' + thirds.join('/') + ' 每層單階梯額外平台=' + extras + ' 特殊=' + specials);
}
// 11. 高速下墜不穿透平台
{
  const g = fresh(); const pl = g.players[0]; pl.y = 100; pl.vy = CFG.physics.maxFall;
  const p = placeOn(g, 'normal'); p.y = pl.y + CFG.player.h + 4;
  Engine.step(g, [{}]);
  ok(pl.standing === p.id, '最大下墜速度不穿透平台');
}
// 12. 刷新率一致性：60/120/144Hz 渲染累積器在相同真實時間內推進相同 tick 數、結果一致
{
  function runAtHz(hz) {
    const g = fresh();
    let acc = 0; const frameMs = 1000 / hz, tickMs = 1000 / 60;
    for (let f = 0; f < hz * 10; f++) { // 10 秒
      acc += frameMs;
      while (acc >= tickMs - 0.001) { acc -= tickMs; const pl=g.players[0]; pl.hp=12; pl.invincible=5; if(!pl.alive){pl.alive=true;pl.y=200;pl.vy=0;g.over=false;} Engine.step(g, [{ right: g.tick % 120 < 60, left: g.tick % 120 >= 60 }]); }
    }
    return { tick: g.tick, x: Math.round(g.players[0].x * 100), floor: g.floor };
  }
  const a = runAtHz(60), b = runAtHz(120), c = runAtHz(144);
  ok(a.tick === 600 && b.tick === 600 && c.tick === 600 && a.x === b.x && b.x === c.x,
    '60/120/144Hz 速度一致 ticks=' + [a.tick, b.tick, c.tick].join('/') + ' x=' + a.x);
}
// 13. 多人同場：10 人同平台、出生分散、排名 1~10
{
  const players = CFG.styles.slice(0, 10).map((st, i) => ({ name: 'P' + (i + 1), char: st.id }));
  const g = Engine.createGame({ seed: 999, players });
  const xs = g.players.map(p => Math.round(p.x));
  ok(g.players.length === 10 && new Set(xs).size === 10 && Math.min(...xs) >= CFG.world.wall && Math.max(...xs) <= CFG.world.w - CFG.world.wall - CFG.player.w,
    '10 人同場建立、出生位置分散不重疊 x=' + xs.join(','));
  for (let t = 0; t < 120; t++) Engine.step(g, players.map(() => ({})));
  const snap = Engine.snapshot(g);
  ok(snap.players.length === 10 && snap.platforms.length > 5, '快照含 10 玩家與共用平台');
  const rank = Engine.ranking(g);
  ok(rank.length === 10 && rank[0].rank === 1 && rank[9].rank === 10, '排名產生 1~10 名');
  ok(new Set(snap.players.map(p => p.char)).size === 10, '10 人不同造型快照同步 ' + snap.players.map(p => p.char).join('/'));
}
// 14. 精靈圖完整性：11 動作、每格 14x17、6 像素配色、7 款造型、大頭姿勢檔齊全
{
  const fs = require('fs'), path = require('path');
  let good = Sprites.ACTIONS.length === 11 && CFG.characters.length === 10 && CFG.styles.length === 20 && CFG.characters[0].name==='1P 黃' && CFG.characters[1].name==='2P 綠' && !CFG.isStyle('pixel') && !CFG.isStyle('shige');
  for (const a of Sprites.ACTIONS) for (const f of Sprites.FRAMES[a]) {
    if (f.length !== 17 || f.some(r => r.length !== 14)) good = false;
  }
  ok(good, '11 種逐影格動作 x 14x17、經典10配色+19自訂共20款（師哥/像素已移除）');
  // 大頭 6 款 x 11 動作對應姿勢檔都存在（含死亡 down、失敗 lose）
  let filesOk = true, checked = 0;
  for (const st of CFG.styles) {
    if (st.id === 'classic') continue;
    for (const a of Sprites.ACTIONS) for (const pose of Sprites.BIG_POSES[a]) {
      checked++;
      if (!fs.existsSync(path.join(__dirname, '..', 'public', 'assets', 'chars', st.id, pose + '.png'))) filesOk = false;
    }
  }
  ok(filesOk, '大頭 19 款 x 11 動作姿勢檔齊全（檢查 ' + checked + ' 處對應，含死亡/失敗）');
}
// 14b. 造型清洗：合法保留、非法回預設、舊數字轉像素；造型不影響物理
{
  const g = Engine.createGame({ seed: 5, players: [
    { name: 'A', char: 'banana' }, { name: 'B', char: 'shige' }, { name: 'C', char: 3 }, { name: 'D' },
  ] });
  ok(g.players.map(p => p.char).join('/') === 'banana/classic/classic/classic',
    '造型清洗 合法保留/非法與舊像素與數字皆 fallback 經典人物：' + g.players.map(p => p.char).join('/'));
  const g1 = Engine.createGame({ seed: 77, players: [{ name: 'A', char: 'helmet' }] });
  const g2 = Engine.createGame({ seed: 77, players: [{ name: 'A', char: 'banana' }] });
  for (let t = 0; t < 600; t++) { Engine.step(g1, [{ right: t % 120 < 60 }]); Engine.step(g2, [{ right: t % 120 < 60 }]); }
  const p1 = g1.players[0], p2 = g2.players[0];
  ok(p1.x === p2.x && p1.y === p2.y && p1.hp === p2.hp && g1.floor === g2.floor,
    '不同造型物理完全相同 x=' + p1.x.toFixed(1) + ' hp=' + p1.hp);
}
// 14c. 旋轉地板（翻轉階）：踩踏觸發翻轉倒數、翻完消失玩家掉落；可開關停用
{
  const g = fresh(); const pl = g.players[0]; pl.y = 200;
  const p = placeOn(g, 'flip');
  for (let t = 0; t < 30 && pl.standing == null; t++) Engine.step(g, [{}]);
  ok(p.state === 'flipping' && p.timer > 0, '旋轉地板踩踏觸發翻轉倒數 timer=' + p.timer);
  ok(CFG.physics.flipTicks === 20, '旋轉翻轉調快 20tick 約0.33秒（原32tick）');
  for (let t = 0; t < CFG.physics.flipTicks + 5; t++) Engine.step(g, [{}]);
  ok(p.state === 'gone' && pl.standing == null, '旋轉地板翻完暫隱藏、玩家掉落');
  for (let t = 0; t < CFG.physics.flipRestoreTicks + 5; t++) { pl.hp = 12; pl.invincible = 5; if (!pl.alive) { pl.alive = true; pl.y = 200; pl.vy = 0; g.over = false; } Engine.step(g, [{}]); } // 等待恢復期間保持存活，避免停局凍結計時
  ok(p.state === 'solid', '旋轉地板翻完恢復（10人後到仍有路線）');
  const m = Engine.generateMap(42, 100, { floor: 80, disabledTypes: ['flip'] });
  ok(!m.rows.flatMap(r => r.platforms).some(q => q.type === 'flip'), '旋轉地板可開關停用（disabledTypes）');
}
// 15. 百層模式到 B100 結算
{
  const g = Engine.createGame({ seed: 7, players: [{ name: 'A', char: 'helmet' }], maxFloor: 100, riseScale: 60 });
  const pl = g.players[0];
  for (let t = 0; t < 20000 && !g.over; t++) { pl.hp = 12; pl.invincible = 5; if (!pl.alive) { pl.alive = true; pl.y = 200; pl.vy = 0; } Engine.step(g, [{}]); }
  ok(g.over && g.floor >= 100, '百層挑戰到 B100 結算 floor=' + g.floor);
}
// 16. 出生安全（2026-12-25 修復）：1~10 人全員出生站在起始平台上、開局不掉落死亡
{
  let spawnOk = true, idleDeaths = 0;
  for (let n = 1; n <= 10; n++) for (let s = 1; s <= 20; s++) {
    const g = Engine.createGame({ seed: s * 7919, players: Array.from({ length: n }, (_, i) => ({ name: 'P' + i })) });
    const st = g.platforms[0];
    if (!g.players.every(p => p.standing === st.id && p.x >= st.x && p.x + CFG.player.w <= st.x + st.w && p.y + CFG.player.h === st.y)) spawnOk = false;
    const xs = g.players.map(p => p.x).sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) if (xs[i] - xs[i - 1] < CFG.player.w) spawnOk = false; // 不重疊
    for (let t = 0; t < 60; t++) Engine.step(g, Array(n).fill({}));
    idleDeaths += g.players.filter(p => !p.alive).length;
  }
  ok(spawnOk, '1~10人x20場全員出生站在起始安全平台上、不重疊');
  ok(idleDeaths === 0, '1~10人x20場開局1秒無操作死亡0（舊版10人3秒56/200死亡）deaths=' + idleDeaths);
}
// 17. 開局捲速漸進（2026-12-25 使用者回報：一開始下降太快、起始平台來不及逃走）
{
  const R = CFG.startRamp;
  ok(Math.abs(Engine.rampFactor(0) - R.startFactor) < 1e-9 && Engine.rampFactor(R.ticks) === 1 && Engine.rampFactor(R.ticks + 600) === 1,
    'ramp 起步 ' + R.startFactor + ' 倍、' + (R.ticks / 60) + '秒到正常捲速、之後維持1倍');
  let mono = true, prev = 0;
  for (let t = 0; t <= R.ticks; t += 10) { const f = Engine.rampFactor(t); if (f < prev) mono = false; prev = f; }
  ok(mono, 'ramp 單調平順加速（smoothstep 無頓挫）');
  // 起始平台被推到頂刺時間：普通難度舊版1.77秒 -> ramp後>3.5秒；逃離起始平台約0.87秒
  const g = Engine.createGame({ seed: 42, players: Array.from({ length: 10 }, (_, i) => ({ name: 'P' + i })) });
  let ceilTick = null; const marks = {};
  for (let t = 1; t <= 600; t++) {
    g.players.forEach(p => { p.hp = 12; p.invincible = 5; if (!p.alive) { p.alive = true; p.y = 200; } });
    Engine.step(g, Array(10).fill({}));
    if ([180, 300, 600].includes(t)) marks[t] = g.scroll;
    const sp = g.platforms.find(p => p.start);
    if (ceilTick === null && sp && sp.y - CFG.player.h <= CFG.world.ceilingH) ceilTick = t;
  }
  ok(ceilTick / 60 > 3.5, '普通10人起始平台推到頂刺 ' + (ceilTick / 60).toFixed(2) + '秒（舊版1.77秒，逃離約0.87秒）');
  const lateRate = (marks[600] - marks[300]) / CFG.floorPx / 5;
  ok(lateRate > 1.05 && lateRate < 1.30, '5-10秒捲速回到普通約1.16層/秒 實測' + lateRate.toFixed(2));
  ok(marks[180] / CFG.floorPx / 3 < 0.6, '開局0-3秒僅約0.50層/秒（舊版1.16）實測' + (marks[180] / CFG.floorPx / 3).toFixed(2));
  // 重賽重新 ramp：新建 game tick=0 速度曲線重來；snapshot rise 與 step 同源（客戶端預測一致）
  const g2 = Engine.createGame({ seed: 42, players: [{ name: 'A' }] });
  ok(Math.abs(Engine.snapshot(g2).rise - Engine.difficultyAt(1, 'normal').rise * R.startFactor) < 1e-9,
    '重賽/新局重新 ramp，snapshot rise=正常捲速x' + R.startFactor);
  // ramp 速度下地圖過渡仍可達（慢速驗證抽驗：以 ramp 中段速度模擬安全路線過渡）
  const m = Engine.generateMap(123, 60, { difficulty: 'normal' });
  let transOk = 0, transN = 0;
  for (let i = 1; i < Math.min(12, m.rows.length); i++) {
    const sim = Engine.simulateTransition(m.rows[i - 1].safe, m.rows[i].platforms, m.rows[i].rise * Engine.rampFactor(120), null);
    transN++; if (sim.ok) transOk++;
  }
  ok(transOk === transN, 'ramp中段速度(2秒時' + Engine.rampFactor(120).toFixed(2) + '倍)安全路線過渡抽驗 ' + transOk + '/' + transN);
}

// 18. 頂刺扣血必死 + 同平台只回血一次（2026-12-25 使用者回報：被上面刺扣血條怎麼不會死）
{
  // 根因：舊版頂刺-5後彈下落回同平台每次+1回血、無敵1.5秒擋下一次頂刺，淨損約0永生
  const g = fresh(); const pl = g.players[0];
  const seq = [];
  for (let t = 0; t < 3600 && !g.over; t++) { const b = pl.hp; Engine.step(g, [{}]); if (pl.hp !== b) seq.push(pl.hp); }
  ok(!pl.alive && pl.deathCause === 'ceiling' && pl.hp === 0,
    '無操作被推到頂刺持續接觸死亡 cause=' + pl.deathCause + ' hp序列=' + seq.join('->') + ' 用時' + (g.tick / 60).toFixed(2) + '秒');
  ok(seq.filter((v, i) => i === 0 || v < seq[i - 1]).length >= 3, '頂刺至少扣血3次至死（獨立冷卻0.75秒、不吃一般無敵）');
}
{
  const g = fresh(); const pl = g.players[0]; pl.hp = 8; pl.y = 200;
  const p = placeOn(g, 'normal');
  for (let t = 0; t < 30 && pl.standing == null; t++) Engine.step(g, [{}]);
  const hp1 = pl.hp;
  pl.standing = null; pl.y = p.y - CFG.player.h - 20; pl.vy = 2; // 再次落回同一平台
  for (let t = 0; t < 30 && pl.standing == null; t++) Engine.step(g, [{}]);
  ok(hp1 === 9 && pl.hp === 9, '同一平台只回血一次（反覆落回不回血）hp=' + hp1 + '->' + pl.hp);
}
// 19. AI個性系統（2026-12-25：改聰明/不一直被刺/每個不同思想/不都走同一邊）+ 平台寬度+25%
{
  ok(AI.PERSONALITIES.length === 9 && new Set(AI.PERSONALITIES.map(x => x.name)).size === 9,
    'AI 9種個性：' + AI.PERSONALITIES.map(x => x.name).join('/'));
  ok(AI.personalityOf(4).side === -1 && AI.personalityOf(5).side === 1, '左派/右派左右偏好分散');
  // 10人同場（9 AI個性）20場：出口左右分布 + 存活差異 + 不卡
  let sideL = 0, sideR = 0; const med = {};
  for (let seed = 1; seed <= 20; seed++) {
    const g = Engine.createGame({ seed: seed * 31337, difficulty: 'normal',
      players: Array.from({ length: 10 }, (_, i) => ({ name: 'AI' + i, ai: true })) });
    let last = g.players.map(p => p.standing);
    for (let t = 0; t < 60 * 90 && !g.over; t++) {
      Engine.step(g, g.players.map(p => AI.aiInput(g, p)));
      g.players.forEach((p, i) => { if (last[i] != null && p.standing == null && p.alive) { if (p.vx < 0) sideL++; else if (p.vx > 0) sideR++; } last[i] = p.standing; });
      g.events.splice(0);
    }
    g.players.forEach((p, i) => { const n = AI.personalityOf(i).name; (med[n] = med[n] || []).push(p.bestFloor); });
  }
  const ratio = sideL / Math.max(1, sideL + sideR);
  ok(ratio > 0.35 && ratio < 0.65, 'AI離開方向左右分布 L' + sideL + '/R' + sideR + '（不全擠同一邊）');
  const medians = Object.values(med).map(a => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)]);
  ok(Math.max(...medians) > Math.min(...medians), '各AI個性存活樓層中位數有差異 ' + medians.join('/'));
  // 平台寬度+25%：三難度生成寬度落在新範圍、每層一個階梯
  let wOk = true;
  for (const d of ['easy', 'normal', 'hard']) {
    const m = Engine.generateMap(424242, 60, { difficulty: d });
    const D = CFG.difficulties[d];
    if (!m.rows.slice(1).every(r => r.platforms.length === 1 && r.safe.w >= D.wMin && r.safe.w <= D.wMax)) wOk = false;
  }
  ok(wOk, '平台寬度+25%（簡單78-100/普通70-93/困難63-85）且每層一個階梯');
}
console.log(`\nengine.test: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
