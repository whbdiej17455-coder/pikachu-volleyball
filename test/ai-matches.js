'use strict';
/* 20 automated AI matches (AI vs AI, rotating difficulties/seeds, winScore 5
   for bounded runtime) + 4 full-length 15-point matches. */
const assert = require('assert');
const { Game } = require('../shared/engine');
const IDLE = [{ x:0,y:0,p:0 }, { x:0,y:0,p:0 }];
const diffs = ['easy', 'normal', 'hard', 'super'];
let totalFrames = 0, results = [];
for (let i = 0; i < 20; i++) {
  const d0 = diffs[i % 4], d1 = diffs[(i + 1) % 4];
  const g = new Game({ seed: 1000 + i * 17, winScore: 5, ai: [d0, d1] });
  let frames = 0;
  while (g.phase !== 'ended' && frames < 400000) { g.step(IDLE); frames++; }
  assert.strictEqual(g.phase, 'ended', `match ${i} did not finish`);
  assert(g.scores[g.winner] === 5, `match ${i} winner score`);
  totalFrames += frames;
  results.push(`${d0} vs ${d1}: ${g.scores[0]}-${g.scores[1]} (${frames}f)`);
}
console.log(results.join('\n'));
console.log(`20 AI matches finished, total frames ${totalFrames}, avg ${Math.round(totalFrames / 20)}`);

let full = [];
for (let i = 0; i < 4; i++) {
  const g = new Game({ seed: 555 + i, winScore: 15, ai: ['normal', 'normal'] });
  let frames = 0;
  while (g.phase !== 'ended' && frames < 800000) { g.step(IDLE); frames++; }
  assert.strictEqual(g.phase, 'ended');
  assert(g.scores[g.winner] === 15);
  full.push(`15pt normal vs normal seed${555 + i}: ${g.scores[0]}-${g.scores[1]} (${frames}f, ~${(frames / 25 / 60).toFixed(1)}min@25fps)`);
}
console.log(full.join('\n'));
console.log('ai-matches: PASS');
