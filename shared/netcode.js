'use strict';
/* V3.3 netcode: compact snapshot codec + client-side prediction +
   interpolation buffer. Shared by server (encode), browser (decode /
   predict / interpolate) and node tests. Clean-room, no copied code.
   Latency model: own player is predicted locally the same frame the key
   is pressed (0 ms perceived), then reconciled against the authoritative
   snapshot by restoring it and replaying inputs the server has not yet
   applied; opponent + ball render from a ~70 ms interpolation buffer so
   25 Hz snapshots look smooth instead of stepping. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PikaNet = factory();
})(typeof self !== 'undefined' ? self : this, function () {

  const PHASES = ['ready', 'play', 'point', 'fade', 'gameEnd', 'ended'];

  /* ---- compact state codec (arrays, no repeated keys) ---- */
  function encodeState(s) {
    const b = s.ball;
    return [
      s.frame, PHASES.indexOf(s.phase), s.phaseFrame, s.slowCounter,
      s.scores[0], s.scores[1], s.server, s.winner, s.gameEnded ? 1 : 0,
      s.lastScorer, s.rallyHits, s.rngState, s.winScore, s.fps,
      s.practice ? 1 : 0,
      [b.x, b.y, b.vx, b.vy, b.fineRotation, b.rotation, b.prevX, b.prevY,
       b.prev2X, b.prev2Y, b.isPowerHit ? 1 : 0,
       b.punch ? [b.punch.x, b.punch.y, b.punch.r] : 0],
      s.players.map(p => [p.side, p.x, p.y, p.vy, p.state, p.frame, p.delay,
        p.armDir, p.moving || 0, p.divingDir, p.lying, p.boldness, p.standby,
        p.isAI ? 1 : 0, p.difficulty, p.collision ? 1 : 0, p.facing, p.slot || 0, p.active === false ? 0 : 1]),
      s.playerCount || s.players.length, s.courtW || (s.players.length === 4 ? 576 : 432),
    ];
  }
  function decodeState(a) {
    const b = a[15];
    return {
      frame: a[0], phase: PHASES[a[1]] || 'play', phaseFrame: a[2],
      slowCounter: a[3], scores: [a[4], a[5]], server: a[6], winner: a[7],
      gameEnded: !!a[8], lastScorer: a[9], rallyHits: a[10],
      rngState: a[11], winScore: a[12], fps: a[13], practice: !!a[14],
      ball: { x: b[0], y: b[1], vx: b[2], vy: b[3], fineRotation: b[4],
        rotation: b[5], prevX: b[6], prevY: b[7], prev2X: b[8], prev2Y: b[9],
        isPowerHit: !!b[10],
        punch: b[11] ? { x: b[11][0], y: b[11][1], r: b[11][2] } : null },
      playerCount: a[17] || a[16].length, courtW: a[18] || (a[16].length === 4 ? 576 : 432),
      players: a[16].map(p => ({ side: p[0], x: p[1], y: p[2], vy: p[3],
        state: p[4], frame: p[5], delay: p[6], armDir: p[7], moving: p[8],
        divingDir: p[9], lying: p[10], boldness: p[11], standby: p[12],
        isAI: !!p[13], difficulty: p[14], collision: !!p[15], facing: p[16], slot: p[17] || 0,
        active: p[18] !== 0 })),
    };
  }
  /* render snapshot (what render.js consumes) from a full state */
  function renderSnap(s) {
    const b = s.ball;
    return {
      frame: s.frame, phase: s.phase, phaseFrame: s.phaseFrame,
      scores: s.scores.slice(), server: s.server, winner: s.winner,
      lastScorer: s.lastScorer, rallyHits: s.rallyHits,
      ball: { x: b.x, y: b.y, vx: b.vx, vy: b.vy, rotation: b.rotation,
        fineRotation: b.fineRotation, prevX: b.prevX, prevY: b.prevY,
        prev2X: b.prev2X, prev2Y: b.prev2Y, isPowerHit: b.isPowerHit,
        punch: b.punch ? Object.assign({}, b.punch) : null },
      playerCount: s.playerCount || s.players.length, courtW: s.courtW || (s.players.length === 4 ? 576 : 432),
      players: s.players.map(p => ({ side: p.side, slot: p.slot || 0, active: p.active !== false, x: p.x, y: p.y, vy: p.vy, state: p.state,
        frame: p.frame, facing: p.facing, moving: p.moving || 0,
        divingDir: p.divingDir, boldness: p.boldness })),
    };
  }

  /* ---- client-side prediction for the local player ---- */
  class Predictor {
    constructor(Game, side) {
      this.Game = Game; this.side = side;
      this.game = null; this.inputs = new Map(); // frame -> own input used
      this.lastAuthFrame = -1; this.corrections = [];
    }
    reset(state) {
      this.game = new this.Game({ winScore: state.winScore, fps: state.fps, playerCount: state.playerCount, courtW: state.courtW });
      this.game.restore(state);
      this.inputs.clear();
      this.lastAuthFrame = state.frame;
    }
    /* step one logic frame with the local input, immediately (no RTT wait) */
    stepLocal(input) {
      if (!this.game) return;
      const inp = { x: input.x | 0, y: input.y | 0, p: input.p ? 1 : 0 };
      this.inputs.set(this.game.frame + 1, inp);
      const both = this.game.players.map(() => ({ x: 0, y: 0, p: 0 }));
      both[this.side] = inp;
      this.game.step(both);
      // prune history older than 2 s of frames
      if (this.inputs.size > 120) {
        for (const f of this.inputs.keys()) {
          if (f < this.game.frame - 60) this.inputs.delete(f);
        }
      }
    }
    /* authoritative snapshot arrived: restore + replay inputs after it.
       Returns correction distance (px) for the local player. */
    onAuthoritative(state) {
      if (!this.game) { this.reset(state); return 0; }
      if (state.frame <= this.lastAuthFrame) return 0; // stale / duplicate
      const before = this.game.players[this.side];
      const bx = before.x, by = before.y, targetFrame = this.game.frame;
      this.game.restore(state);
      this.lastAuthFrame = state.frame;
      for (let f = state.frame + 1; f <= targetFrame; f++) {
        const inp = this.inputs.get(f) || { x: 0, y: 0, p: 0 };
        const both = this.game.players.map(() => ({ x: 0, y: 0, p: 0 }));
        both[this.side] = inp;
        this.game.step(both);
      }
      for (const f of [...this.inputs.keys()]) {
        if (f <= state.frame) this.inputs.delete(f);
      }
      const after = this.game.players[this.side];
      const dist = Math.hypot(after.x - bx, after.y - by);
      this.corrections.push(dist);
      if (this.corrections.length > 200) this.corrections.shift();
      return dist;
    }
    snapshot() { return this.game ? renderSnap(this.game.serialize()) : null; }
    get frame() { return this.game ? this.game.frame : -1; }
  }

  /* ---- interpolation buffer for opponent + ball ---- */
  class Interpolator {
    constructor(delayMs) {
      this.delayMs = delayMs == null ? 70 : delayMs;
      this.buf = []; // {at, snap}
    }
    push(snap, atMs) {
      this.buf.push({ at: atMs, snap });
      while (this.buf.length > 12) this.buf.shift();
    }
    clear() { this.buf = []; }
    /* sample at render time; extrapolates ball/opponent up to 80 ms past
       the newest snapshot using last velocity (ball gravity applied). */
    sample(nowMs) {
      const buf = this.buf;
      if (!buf.length) return null;
      const target = nowMs - this.delayMs;
      if (target <= buf[0].at) return buf[0].snap;
      for (let i = 1; i < buf.length; i++) {
        if (buf[i].at >= target) {
          const a = buf[i - 1], b = buf[i];
          const span = Math.max(1, b.at - a.at);
          return lerpSnap(a.snap, b.snap, (target - a.at) / span);
        }
      }
      const last = buf[buf.length - 1];
      const over = Math.min(80, target - last.at);
      if (over <= 0 || buf.length < 2) return last.snap;
      const prev = buf[buf.length - 2];
      const span = Math.max(1, last.at - prev.at);
      const k = over / span; // in snapshot intervals (~40 ms each)
      const s = JSON.parse(JSON.stringify(last.snap));
      // ball: local physics extrapolation (vx const, vy + gravity/frame)
      const frames = k; // 1 interval == 1 logic frame at 25 Hz broadcast
      s.ball.x += s.ball.vx * frames;
      s.ball.y += s.ball.vy * frames + 0.5 * frames * frames;
      s.players.forEach((p, i) => {
        if (!prev.snap.players[i]) return;
        p.x += (last.snap.players[i].x - prev.snap.players[i].x) * k;
        p.y += (last.snap.players[i].y - prev.snap.players[i].y) * k;
      });
      return s;
    }
  }
  function lerpSnap(a, b, alpha) {
    if (alpha >= 1) return b;
    const lerp = (u, v) => u + (v - u) * alpha;
    const s = JSON.parse(JSON.stringify(b));
    s.ball.x = lerp(a.ball.x, b.ball.x); s.ball.y = lerp(a.ball.y, b.ball.y);
    s.players.forEach((p, i) => {
      if (!a.players[i]) return;
      p.x = lerp(a.players[i].x, b.players[i].x);
      p.y = lerp(a.players[i].y, b.players[i].y);
    });
    return s;
  }

  return { encodeState, decodeState, renderSnap, Predictor, Interpolator, PHASES };
});
