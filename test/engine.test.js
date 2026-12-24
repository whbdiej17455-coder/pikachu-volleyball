// 引擎自動化測試：物理/平台/生命/生成可通行/刷新率一致性
const Engine = require('../shared/engine.js');
const CFG = require('../shared/config.js');
const Sprites = require('../shared/sprites.js');
let pass = 0, fail = 0;
function ok(cond, name) { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name); } }
function fresh(players, opts) { return Engine.createGame(Object.assign({ seed: 12345, players: players || [{ name: 'A', char: 'shige' }] }, opts || {})); }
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
  for (let t = 0; t < 120; t++) Engine.step(g, [{}]);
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
  const p = placeOn(g, 'fragile');
  for (let t = 0; t < 30 && pl.standing == null; t++) Engine.step(g, [{}]);
  ok(p.state === 'cracking', '易碎平台踩踏進入崩塌倒數');
  for (let t = 0; t < CFG.physics.fragileTicks + 5; t++) Engine.step(g, [{}]);
  ok(!g.platforms.includes(p) && pl.standing == null, '易碎平台崩塌消失、玩家下墜');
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
  ok(Engine.difficultyAt(5).name === '新手' && Engine.difficultyAt(20).name === '普通' && Engine.difficultyAt(90).name === '極限' && Engine.difficultyAt(150).name === '無限', '難度分段正確');
  const pl = g.players[0]; pl.hp = 12;
  for (let t = 0; t < 3600 && g.floor < 5; t++) { pl.hp = 12; pl.invincible = 10; Engine.step(g, [{}]); if (!pl.alive) break; }
  ok(g.floor >= 3, '樓層隨捲動推進 floor=' + g.floor);
}
// 10. 平台生成可通行（100 種子 x 長時間生成檢查相鄰平台可達）
{
  let allOk = true, checked = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const g = Engine.createGame({ seed: seed * 7919, players: [{ name: 'A', char: 'shige' }] });
    const pl = g.players[0];
    for (let t = 0; t < 1800; t++) {
      pl.hp = 12; pl.invincible = 5; if (!pl.alive) { pl.alive = true; pl.y = 200; }
      Engine.step(g, [{}]);
      const ps = g.platforms.slice().sort((a, b) => a.y - b.y);
      for (let i = 1; i < ps.length; i++) {
        if (ps[i].y - ps[i - 1].y > 20) { checked++; if (!Engine.reachable(ps[i - 1], ps[i])) allOk = false; }
      }
    }
  }
  ok(allOk && checked > 10000, '平台生成可通行路徑驗證（檢查 ' + checked + ' 對相鄰平台）');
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
// 13. 多人同場：6 人同平台、易碎共用、排名
{
  const players = CFG.styles.slice(0, 6).map((st, i) => ({ name: 'P' + (i + 1), char: st.id }));
  const g = Engine.createGame({ seed: 999, players });
  for (let t = 0; t < 120; t++) Engine.step(g, players.map(() => ({})));
  ok(g.players.length === 6, '6 人同場建立');
  const snap = Engine.snapshot(g);
  ok(snap.players.length === 6 && snap.platforms.length > 5, '快照含 6 玩家與共用平台');
  const rank = Engine.ranking(g);
  ok(rank.length === 6 && rank[0].rank === 1, '排名產生 1~6 名');
  ok(new Set(snap.players.map(p => p.char)).size === 6, '6 人不同造型快照同步 ' + snap.players.map(p => p.char).join('/'));
}
// 14. 精靈圖完整性：11 動作、每格 14x17、6 像素配色、7 款造型、大頭姿勢檔齊全
{
  const fs = require('fs'), path = require('path');
  let good = Sprites.ACTIONS.length === 11 && CFG.characters.length === 6 && CFG.styles.length === 7;
  for (const a of Sprites.ACTIONS) for (const f of Sprites.FRAMES[a]) {
    if (f.length !== 17 || f.some(r => r.length !== 14)) good = false;
  }
  ok(good, '11 種逐影格動作 x 14x17 像素圖、6 像素配色、7 款造型完整');
  // 大頭 6 款 x 11 動作對應姿勢檔都存在（含死亡 down、失敗 lose）
  let filesOk = true, checked = 0;
  for (const st of CFG.styles) {
    if (st.id === 'pixel') continue;
    for (const a of Sprites.ACTIONS) for (const pose of Sprites.BIG_POSES[a]) {
      checked++;
      if (!fs.existsSync(path.join(__dirname, '..', 'public', 'assets', 'chars', st.id, pose + '.png'))) filesOk = false;
    }
  }
  ok(filesOk, '大頭 6 款 x 11 動作姿勢檔齊全（檢查 ' + checked + ' 處對應，含死亡/失敗）');
}
// 14b. 造型清洗：合法保留、非法回預設、舊數字轉像素；造型不影響物理
{
  const g = Engine.createGame({ seed: 5, players: [
    { name: 'A', char: 'banana' }, { name: 'B', char: 'hacker' }, { name: 'C', char: 3 }, { name: 'D' },
  ] });
  ok(g.players.map(p => p.char).join('/') === 'banana/shige/pixel/shige',
    '造型清洗 合法保留/非法回預設/舊數字轉像素：' + g.players.map(p => p.char).join('/'));
  const g1 = Engine.createGame({ seed: 77, players: [{ name: 'A', char: 'shige' }] });
  const g2 = Engine.createGame({ seed: 77, players: [{ name: 'A', char: 'banana' }] });
  for (let t = 0; t < 600; t++) { Engine.step(g1, [{ right: t % 120 < 60 }]); Engine.step(g2, [{ right: t % 120 < 60 }]); }
  const p1 = g1.players[0], p2 = g2.players[0];
  ok(p1.x === p2.x && p1.y === p2.y && p1.hp === p2.hp && g1.floor === g2.floor,
    '不同造型物理完全相同 x=' + p1.x.toFixed(1) + ' hp=' + p1.hp);
}
// 15. 百層模式到 B100 結算
{
  const g = Engine.createGame({ seed: 7, players: [{ name: 'A', char: 'pixel' }], maxFloor: 100, riseScale: 60 });
  const pl = g.players[0];
  for (let t = 0; t < 20000 && !g.over; t++) { pl.hp = 12; pl.invincible = 5; if (!pl.alive) { pl.alive = true; pl.y = 200; pl.vy = 0; } Engine.step(g, [{}]); }
  ok(g.over && g.floor >= 100, '百層挑戰到 B100 結算 floor=' + g.floor);
}
console.log(`\nengine.test: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
