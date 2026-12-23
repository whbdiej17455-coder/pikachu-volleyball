'use strict';
/* V3.3 latency simulation: authoritative server Game + client Predictor
   with artificial one-way delay. Measures perceived input response
   (old: wait for snapshot round-trip; new: local prediction) and
   reconciliation correction size at RTT 50/100/200 ms. */
const assert = require('assert');
const { Game } = require('../shared/engine');
const Net = require('../shared/netcode');

function simulate(rttMs) {
  const fps = 25, frameMs = 1000 / fps;
  const oneWayFrames = Math.max(0, Math.round((rttMs / 2) / frameMs));
  const server = new Game({ winScore: 15, fps, seed: 7, server: 0 });
  server.phase = 'play'; server.ball.x = 300; server.ball.y = 60; server.ball.vy = 0;
  const pred = new Net.Predictor(Game, 0);
  pred.reset(server.serialize());
  const interp = new Net.Interpolator(70);

  // delay queues: inputs client->server, snapshots server->client
  const inQ = [], snapQ = [];
  let serverInput = { x: 0, y: 0, p: 0 };
  const pressFrame = 10;           // client presses Right at frame 10
  let oldMovedAt = null, newMovedAt = null;
  const startX = server.players[0].x;
  let lastAuthSnap = Net.renderSnap(server.serialize());
  const corrections = [];

  for (let f = 1; f <= 160; f++) {
    const myInput = f >= pressFrame && f < pressFrame + 25
      ? { x: 1, y: 0, p: f === pressFrame + 12 ? 1 : 0 }
      : { x: 0, y: 0, p: 0 };
    // client: predict immediately + send input (delayed)
    pred.stepLocal(myInput);
    if (newMovedAt == null && pred.game.players[0].x !== startX) newMovedAt = f;
    inQ.push({ at: f + oneWayFrames, input: myInput });
    // server: apply due inputs, step, broadcast snapshot (delayed)
    for (const q of inQ) if (q.at === f) serverInput = q.input;
    server.step([serverInput, { x: 0, y: 0, p: 0 }]);
    snapQ.push({ at: f + oneWayFrames, state: server.serialize() });
    // client: receive due snapshots, reconcile + feed interpolation
    for (const q of snapQ) {
      if (q.at === f) {
        corrections.push(pred.onAuthoritative(q.state));
        lastAuthSnap = Net.renderSnap(q.state);
        interp.push(lastAuthSnap, f * frameMs);
        if (oldMovedAt == null && lastAuthSnap.players[0].x !== startX) oldMovedAt = f;
      }
    }
  }
  // settle: flush remaining snapshots, both ends must agree exactly
  for (const q of snapQ) pred.onAuthoritative(q.state);
  const interpSample = interp.sample(160 * frameMs);
  const avgCorr = corrections.reduce((a, b) => a + b, 0) / Math.max(1, corrections.length);
  const maxCorr = Math.max(0, ...corrections);
  return {
    rttMs, oneWayFrames,
    oldResponseMs: oldMovedAt == null ? null : (oldMovedAt - pressFrame) * frameMs,
    newResponseMs: newMovedAt == null ? null : (newMovedAt - pressFrame) * frameMs,
    avgCorr: +avgCorr.toFixed(2), maxCorr,
    finalHashMatch: pred.game.hash() === server.hash(),
    interpOk: !!interpSample && Number.isFinite(interpSample.ball.x),
  };
}

let pass = 0;
for (const rtt of [50, 100, 200]) {
  const r = simulate(rtt);
  console.log(`RTT ${r.rttMs}ms: 舊版自己移動延遲 ${r.oldResponseMs}ms -> 預測後 ${r.newResponseMs}ms` +
    ` | 校正平均 ${r.avgCorr}px 最大 ${r.maxCorr}px | 兩端一致 ${r.finalHashMatch} | 插值 ${r.interpOk}`);
  assert(r.newResponseMs <= 40, 'prediction responds within one frame');
  assert(r.oldResponseMs > r.newResponseMs, 'old path slower than prediction');
  assert(r.finalHashMatch, 'predicted state converges to authoritative hash');
  assert(r.interpOk, 'interpolation sample finite');
  pass++;
}
// codec round-trip + size
const g = new Game({ seed: 3 }); g.phase = 'play';
for (let i = 0; i < 60; i++) g.step([{ x: 1, y: 0, p: 0 }, { x: -1, y: 0, p: 0 }]);
const oldBytes = Buffer.byteLength(JSON.stringify(
  { t: 'snap', snap: g.snapshot(), hash: g.hash(), events: [] }));
const newBytes = Buffer.byteLength(JSON.stringify(
  { t: 'snap', d: Net.encodeState(g.serialize()), ack: [1, 1] }));
const restored = new Game({}); restored.restore(Net.decodeState(Net.encodeState(g.serialize())));
assert.strictEqual(restored.hash(), g.hash(), 'codec round-trip preserves hash');
console.log(`快照大小: 舊 ${oldBytes} bytes -> 新 ${newBytes} bytes（${Math.round((1 - newBytes / oldBytes) * 100)}% 縮小）`);
assert(newBytes < oldBytes, 'compact snapshot smaller');
console.log(`latency.test: ${pass}/3 RTT 情境通過`);
