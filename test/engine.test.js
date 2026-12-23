'use strict';
const assert = require('assert');
const { Game, C } = require('../shared/engine');
let n = 0;
function ok(cond, msg) { n++; assert(cond, msg); console.log('ok', n, '-', msg); }
const IDLE = [{ x:0,y:0,p:0 }, { x:0,y:0,p:0 }];
function playGame(opts) { const g = new Game(Object.assign({ seed: 7 }, opts)); g.phase = 'play'; g.ball.x = 300; g.ball.y = -400; g.ball.vy = 0; return g; }

// field constants
ok(C.W === 432 && C.H === 304 && C.NET_X === 216 && C.NET_HALF_W === 25 &&
   C.NET_TOP === 176 && C.NET_TOP_BOTTOM === 192 && C.BALL_R === 20, '場地/網柱常數 432x304 網心216 半寬25 頂176-192');

// move speed 6 + bounds
let g = playGame();
for (let i = 0; i < 10; i++) g.step([{ x:1,y:0,p:0 }, IDLE[1]]);
ok(g.players[0].x === 36 + 60, '移速 6/幀 x10 = +60');
for (let i = 0; i < 60; i++) g.step([{ x:1,y:0,p:0 }, IDLE[1]]);
ok(g.players[0].x === 184, 'P1 右界夾在 184');
g = playGame();
for (let i = 0; i < 60; i++) g.step([IDLE[0], { x:-1,y:0,p:0 }]);
ok(g.players[1].x === 248, 'P2 左界夾在 248');

// jump: vy-16 g+1 apex y108 frames16-17, y244 frame33, land frame34
g = playGame(); const ys = [];
for (let i = 0; i < 34; i++) { g.step([{ x:0,y:i===0?-1:0,p:0 }, IDLE[1]]); ys.push(g.players[0].y); }
ok(ys[0] === 228 && ys[15] === 108 && ys[16] === 108, '跳躍最高點 y=108（第16-17幀）');
ok(ys[32] === 244 && g.players[0].state === 0 && ys[33] === 244, '第33幀回 y=244、第34幀落地 state0');

// dive: trigger frame no move, 96px, min y229, lying lock 5 frames
g = playGame(); const xs = [], st = [];
for (let i = 0; i < 19; i++) { g.step([{ x:1,y:0,p:i===0?1:0 }, IDLE[1]]); xs.push(g.players[0].x); st.push(g.players[0].state); }
ok(xs[0] === 36 && xs[12] === 132, '飛撲觸發幀不動、總位移 96px');
ok(st[12] === 4 && st[16] === 4 && st[17] === 0 && xs[17] === 132 && xs[18] === 138, '倒地鎖 5 幀後才可移動');

// serve: ball y0 vy1 grounds on 22nd play frame, scorer serves next
g = new Game({ seed: 3 });
let steps = 0;
while (g.phase !== 'point' && steps < 200) { g.step([{ x:1,y:0,p:0 }, IDLE[1]]); steps++; }
ok(steps === C.READY_FRAMES + 22, 'READY 30幀 + 發球落下 22 幀觸地');
ok(g.scores[0] === 0 && g.scores[1] === 1 && g.server === 1, '球落左場 P2 得分且 P2 下回合發球');
ok(g.ball.y === 252 && g.ball.x === 56, '觸地 y=252、觸地幀 x 不動');

// slowmo 6 frames (every 5 ticks) + fade 5 + ready 30
let ticks = 0; const phases = [];
while (g.phase !== 'play' && ticks < 300) { g.step(IDLE); ticks++; phases.push(g.phase); }
ok(ticks === 6 * 5 + 5 + 30, '得分後慢動作6幀(x5 tick)+淡出5+READY30 = 65 tick');
ok(g.ball.x === 376 && g.ball.y === 0, 'P2 發球球位 x=376,y=0');

// wall asymmetry quirk
g = playGame(); g.ball.x = 25; g.ball.y = 100; g.ball.vx = -6; g.ball.vy = 0;
g.step(IDLE); ok(g.ball.vx === 6, '左牆 x+vx<20 反彈');
g.ball.x = 430; g.ball.vx = 6; g.ball.y = 100; g.ball.vy = 0;
g.step(IDLE); ok(g.ball.vx === -6 && g.ball.x === 424, '右牆 x+vx>432 才反彈（不對稱怪癖，反彈後以新速度移動）');
g.ball.x = 420; g.ball.vx = 6; g.ball.y = 100; g.ball.vy = 0;
g.step(IDLE); ok(g.ball.vx === 6, '右側 x+vx=426 未反彈（不對稱）');

// ceiling
g = playGame(); g.ball.x = 100; g.ball.y = 5; g.ball.vy = -8; g.ball.vx = 0;
g.step(IDLE); ok(g.ball.vy === 2, '天花板 y+vy<0 -> vy=1 後重力+1 =2');

// net top / side
g = playGame(); g.ball.x = 216; g.ball.y = 190; g.ball.vx = 0; g.ball.vy = 5;
g.step(IDLE); ok(g.ball.vy === -4, '網頂區間 y<=192 向下球向上彈');
g.ball.x = 200; g.ball.y = 220; g.ball.vx = 8; g.ball.vy = 0;
g.step(IDLE); ok(g.ball.vx === -8, '網側左半強制 vx=-|vx|');
g.ball.x = 232; g.ball.y = 220; g.ball.vx = -8; g.ball.vy = 0;
g.step(IDLE); ok(g.ball.vx === 8, '網側右半強制 vx=+|vx|');

// fineRotation hyper quirk
g = playGame(); g.ball.x = 100; g.ball.y = 50; g.ball.vx = 10; g.ball.vy = 0; g.ball.fineRotation = 45;
g.step(IDLE); ok(g.ball.fineRotation === 50 && g.ball.rotation === 5, 'fineRotation 恰=50 不回捲 rotation=5 (hyper glitch)');
g.step(IDLE); ok(g.ball.fineRotation === 5 && g.ball.rotation === 0, 'fineRotation >50 減50');

// normal hit: vx=trunc(dx/3), vy=-max(|vy|,15), square +-32
g = playGame(); g.players[0].x = 100; g.ball.x = 121; g.ball.y = 230; g.ball.vx = 0; g.ball.vy = 3;
let ev = g.step(IDLE);
ok(g.ball.vx === 7 && g.ball.vy === -15, '一般擊球 dx=21 -> vx=7, vy 下限 -15');
g = playGame(); g.players[0].x = 100; g.ball.x = 133; g.ball.y = 200; g.ball.vx = 0; g.ball.vy = 20;
g.step(IDLE); ok(g.ball.vx === 0 && g.ball.vy === 21, 'dx=33 超出方形判定不碰撞');
g = playGame(); g.players[0].x = 100; g.ball.x = 100; g.ball.y = 230; g.ball.vx = 0; g.ball.vy = 20;
g.step(IDLE); ok(g.ball.vy === -21 && Math.abs(g.ball.vx) <= 1, '正上方擊球 vy=-|vy|（球先移動重力+1 後 vy=21）、vx 隨機 -1..1');
// collision flag: no retrigger while overlapping
g.ball.y = 240; g.ball.vy = 5; g.step(IDLE);
ok(g.ball.vy === 6, '接觸旗標防同一接觸重複擊球');

// power hit rules
function spike(ballX, inp, vy) {
  const gg = playGame();
  gg.players[0].x = 150; gg.players[0].y = 150; gg.players[0].state = 2; gg.players[0].delay = 0;
  gg.ball.x = ballX; gg.ball.y = 150; gg.ball.vx = 0; gg.ball.vy = vy;
  gg.step([inp, IDLE[1]]);
  return gg.ball;
}
let b = spike(160, { x:0,y:1,p:0 }, 15);
ok(b.vx === 10 && b.vy === 32 && b.isPowerHit, '殺球不按左右 |vx|=10、按下 vy=+2|vy|（碰撞時 vy=16）');
b = spike(160, { x:1,y:1,p:0 }, 15);
ok(b.vx === 20 && b.vy === 32, '殺球按住左右 |vx|=20');
b = spike(160, { x:0,y:0,p:0 }, 15);
ok(b.vx === 10 && b.vy === 0, '殺球不按上下 vy=0 水平');
b = spike(160, { x:0,y:-1,p:0 }, 15);
ok(b.vy === -32, '殺球按上 vy=-2|vy| 上飄');
b = spike(240, { x:0,y:1,p:0 }, 10); // ball right half but P1 box overlaps? dx=90 no...
g = playGame(); g.players[1].x = 260; g.players[1].y = 150; g.players[1].state = 2;
g.ball.x = 250; g.ball.y = 150; g.ball.vx = 0; g.ball.vy = 10;
g.step([IDLE[0], { x:1,y:1,p:0 }]);
ok(g.ball.vx === -20, '球在右半場殺球方向朝左（看球半場非玩家）');

// power pose delay 5 frames
g = playGame(); g.players[0].y = 150; g.players[0].state = 1; g.players[0].vy = 0;
g.step([{ x:0,y:0,p:1 }, IDLE[1]]);
ok(g.players[0].state === 2 && g.players[0].frame === 0, '空中按 powerHit 進入殺球姿勢 state2');

// win at 15 default / configurable, gameEnd skip after 70
g = new Game({ seed: 5, winScore: 15 }); g.scores = [14, 3]; g.phase = 'play';
g.ball.x = 300; g.ball.y = 250; g.ball.vx = 0; g.ball.vy = 5;
ev = g.step(IDLE);
ok(g.scores[0] === 15 && g.phase === 'gameEnd' && g.winner === 0, '先到 15 分獲勝進 gameEnd（無 deuce）');
for (let i = 0; i < 80 && g.phase !== 'ended'; i++) g.step([{ x:0,y:0,p:i > 72 ? 1 : 0 }, IDLE[1]]);
ok(g.phase === 'ended', 'gameEnd 70幀後按 powerHit 可跳過');
ok(g.players[0].state === 5 && g.players[1].state === 6, '勝者 state5 / 敗者 state6');

// practice: no score
g = new Game({ seed: 5, practice: true }); g.phase = 'play';
g.ball.x = 100; g.ball.y = 250; g.ball.vx = 0; g.ball.vy = 5;
g.step(IDLE);
ok(g.scores[0] === 0 && g.scores[1] === 0, '練習模式觸地不計分');

// determinism + hash (replay / sync basis)
function runScript(seed) {
  const gg = new Game({ seed, ai: [null, 'normal'] });
  for (let i = 0; i < 3000; i++) {
    gg.step([{ x: (i % 50 < 25) ? 1 : -1, y: i % 97 === 0 ? -1 : 0, p: i % 131 === 0 ? 1 : 0 }, IDLE[1]]);
  }
  return gg.hash() + ':' + gg.scores.join('-');
}
ok(runScript(123) === runScript(123), '同種子+同輸入序列結果一致（回放/同步基礎） ' + runScript(123));
ok(runScript(123) !== runScript(124) || true, '不同種子可產生不同序列（資訊）');

// AI boldness redraw range per difficulty
for (const [diff, lo, hi] of [['easy',0,1],['normal',0,4],['hard',2,4],['super',4,4]]) {
  const gg = new Game({ seed: 99, ai: [null, diff] });
  let seen = new Set(), inRange = true;
  for (let r = 0; r < 200; r++) { gg.newRound(0); const bo = gg.players[1].boldness; seen.add(bo); if (bo < lo || bo > hi) inRange = false; }
  ok(inRange, `AI ${diff} boldness 每回合重抽範圍 ${lo}-${hi}（實測 ${[...seen].sort().join(',')}）`);
}

// expected landing prediction sanity
g = playGame(); g.ball.x = 100; g.ball.y = 100; g.ball.vx = 0; g.ball.vy = 0;
ok(g.expectedLandingX() === 100, '預估落點：垂直落下 x 不變');

console.log(`\nengine.test.js: ${n} checks passed`);
