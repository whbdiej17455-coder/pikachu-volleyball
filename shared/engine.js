'use strict';
/* Clean-room reimplementation from behavioural spec (research-spec.md).
   No code/assets copied from gorisanson repos or the 1997 original.
   Shared by server (Node) and browser. Integer physics, fixed timestep. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PikaEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {

  const C = {
    W: 432, H: 304, NET_X: 216, NET_HALF_W: 25, NET_TOP: 176, NET_TOP_BOTTOM: 192,
    PLAYER_HALF: 32, GROUND_Y: 244, BALL_R: 20, BALL_GROUND_Y: 252,
    MOVE: 6, DIVE_VX: 8, DIVE_VY: -5, JUMP_VY: -16, GRAVITY: 1,
    P1_MIN: 32, P1_MAX: 184, P2_MIN: 248, P2_MAX: 400,
    READY_FRAMES: 30, SLOWMO_FRAMES: 6, SLOWMO_DIV: 5, FADE_FRAMES: 5,
    GAME_END_FRAMES: 211, GAME_END_SKIP_AFTER: 70,
  };
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const trunc = Math.trunc;

  // Seeded integer PRNG (mulberry32); rand() -> [0,32767] like spec.
  function makeRng(seed) {
    let s = (seed >>> 0) || 1;
    return {
      next() {
        s = (s + 0x6D2B79F5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      },
      rand() { return Math.floor(this.next() * 32768); },
      get state() { return s; },
      set state(v) { s = v >>> 0; },
    };
  }

  const DIFFICULTY = {
    // boldness: [min, span) redrawn each round; dead: extra dead-zone;
    // killChance: probability AI attempts a computed kill; err: landing error px
    easy:   { boldMin: 0, boldSpan: 2, dead: 7,  killChance: 0.35, err: 26, diveMul: 1.6, label: '簡單' },
    normal: { boldMin: 0, boldSpan: 5, dead: 0,  killChance: 1.0,  err: 0,  diveMul: 1.0, label: '普通（原版）' },
    hard:   { boldMin: 2, boldSpan: 3, dead: -3, killChance: 1.0,  err: 0,  diveMul: 0.8, label: '困難' },
    super:  { boldMin: 4, boldSpan: 1, dead: -5, killChance: 1.0,  err: 0,  diveMul: 0.65, label: '超級' },
  };

  function newPlayer(side, slot) {
    return {
      side, slot: slot || 0, x: side === 0 ? 36 : 396, y: C.GROUND_Y, vy: 0,
      state: 0, frame: 0, delay: 0, armDir: 1, moving: 0,
      divingDir: side === 0 ? 1 : -1, lying: 0,
      boldness: 0, standby: 0, isAI: false, difficulty: 'normal', active: true,
      collision: false, facing: side === 0 ? 1 : -1,
    };
  }

  class Game {
    constructor(opts = {}) {
      this.winScore = opts.winScore || 15;
      this.fps = opts.fps || 25;               // 25 normal / 30 fast (logic only)
      this.practice = !!opts.practice;
      this.seed = (opts.seed != null ? opts.seed : 1) >>> 0;
      this.rng = makeRng(this.seed);
      this.playerCount = opts.playerCount === 4 ? 4 : 2;
      // V3.9: 4P court is longer (576 wide, net centred) so two players
      // cannot cover the whole side by standing still; 2P stays 432.
      this.courtW = opts.courtW || (this.playerCount === 4 ? 576 : 432);
      this.netX = this.courtW / 2;
      this.players = this.playerCount === 4
        ? [newPlayer(0, 0), newPlayer(0, 1), newPlayer(1, 0), newPlayer(1, 1)]
        : [newPlayer(0, 0), newPlayer(1, 0)];
      if (opts.ai) opts.ai.forEach((d, i) => { if (d) { this.players[i].isAI = true; this.players[i].difficulty = d; } });
      if (opts.active) opts.active.forEach((a, i) => { if (this.players[i]) this.players[i].active = a !== false; });
      this.ball = { x: 56, y: 0, vx: 0, vy: 1, fineRotation: 0, rotation: 0,
                    prevX: 56, prevY: 0, prev2X: 56, prev2Y: 0, isPowerHit: false, punch: null };
      this.scores = [0, 0];
      this.server = opts.server || 0;
      this.phase = 'ready';        // ready | play | point | fade | gameEnd | ended
      this.phaseFrame = 0;
      this.slowCounter = 0;
      this.frame = 0;
      this.winner = -1;
      this.gameEnded = false;
      this.rallyHits = 0;
      this.lastScorer = -1;
      this.events = [];
      this.newRound(this.server, true);
    }

    emit(type, data) { this.events.push(Object.assign({ type, frame: this.frame }, data || {})); }

    newRound(server, first) {
      this.server = server;
      const starts = this.playerCount === 4 ? [72, 204, 372, 504] : [36, 396];
      this.players.forEach((p, i) => {
        p.x = starts[i]; p.y = C.GROUND_Y; p.vy = 0;
        p.state = 0; p.frame = 0; p.delay = 0; p.collision = false;
        p.facing = p.side === 0 ? 1 : -1;
        // quirk: divingDir / lying intentionally NOT reset (spec 4.2)
        if (p.isAI) {
          const d = DIFFICULTY[p.difficulty] || DIFFICULTY.normal;
          p.boldness = d.boldMin + (this.rng.rand() % d.boldSpan);
          p.standby = 0;
        }
      });
      const b = this.ball;
      b.x = server === 0 ? 56 : this.courtW - 56; b.y = 0; b.vx = 0; b.vy = 1;
      b.prevX = b.prev2X = b.x; b.prevY = b.prev2Y = b.y;
      b.isPowerHit = false; b.punch = null; b.fineRotation = 0; b.rotation = 0;
      this.rallyHits = 0;
      this.phase = 'ready'; this.phaseFrame = 0; this.slowCounter = 0;
      if (!first) this.emit('ready', { server });
    }

    startMatch(server) {
      this.scores = [0, 0]; this.winner = -1; this.gameEnded = false; this.lastScorer = -1;
      this.newRound(server != null ? server : this.server, true);
      this.emit('matchStart', {});
    }

    // ---- ball vs world; returns true if touched ground this frame ----
    stepBallWorld(b) {
      b.prev2X = b.prevX; b.prev2Y = b.prevY; b.prevX = b.x; b.prevY = b.y;
      // rotation (quirk: fineRotation exactly 50 not wrapped -> rotation 5 = hyper)
      b.fineRotation += trunc(b.vx / 2);
      if (b.fineRotation < 0) b.fineRotation += 50;
      else if (b.fineRotation > 50) b.fineRotation -= 50;
      b.rotation = trunc(b.fineRotation / 10);
      // walls (quirk: left x<20, right x>432 asymmetric)
      if (b.x + b.vx < 20 || b.x + b.vx > this.courtW) b.vx = -b.vx;
      // ceiling
      if (b.y + b.vy < 0) b.vy = 1;
      // net pillar, judged on current position
      if (Math.abs(b.x - this.netX) < C.NET_HALF_W && b.y > C.NET_TOP) {
        if (b.y <= C.NET_TOP_BOTTOM) { if (b.vy > 0) b.vy = -b.vy; }
        else b.vx = (b.x < this.netX ? -1 : 1) * Math.abs(b.vx);
      }
      // ground (quirk: x does not move this frame)
      if (b.y + b.vy > C.BALL_GROUND_Y) {
        b.vy = -b.vy; b.y = C.BALL_GROUND_Y;
        b.punch = { x: b.x, y: 272, r: 20 };
        return true;
      }
      b.y += b.vy; b.x += b.vx; b.vy += C.GRAVITY;
      return false;
    }

    expectedLandingX() {
      const b = Object.assign({}, this.ball);
      for (let i = 0; i < 1000; i++) {
        if (b.x + b.vx < 20 || b.x + b.vx > this.courtW) b.vx = -b.vx;
        if (b.y + b.vy < 0) b.vy = 1;
        if (Math.abs(b.x - this.netX) < C.NET_HALF_W && b.y > C.NET_TOP) {
          if (b.y <= C.NET_TOP_BOTTOM) { if (b.vy > 0) b.vy = -b.vy; }
          else b.vx = (b.x < this.netX ? -1 : 1) * Math.abs(b.vx);
        }
        if (b.y + b.vy > C.BALL_GROUND_Y) return b.x;
        b.y += b.vy; b.x += b.vx; b.vy += 1;
      }
      return b.x;
    }

    // ---- AI (spec section 6, difficulty-scaled) ----
    aiInput(p) {
      const inp = { x: 0, y: 0, p: 0 };
      const b = this.ball;
      const opps = this.players.filter(q => q.side !== p.side && q.active !== false);
      const opp = opps.reduce((a, q) => Math.abs(q.x - b.x) < Math.abs(a.x - b.x) ? q : a, opps[0]);
      const diff = DIFFICULTY[p.difficulty] || DIFFICULTY.normal;
      const bold = p.boldness;
      const landing = this.expectedLandingX();
      const mySideLanding = p.side === 0 ? landing < this.netX : landing >= this.netX;
      const ballMySide = p.side === 0 ? b.x < this.netX : b.x >= this.netX;
      const mid = p.side === 0 ? this.netX / 2 : this.netX + this.netX / 2;

      if (p.state === 1 || p.state === 2) {
        // airborne: chase ball horizontally; kill decision
        if (Math.abs(b.x - p.x) > 8) inp.x = b.x > p.x ? 1 : -1;
        if (p.state === 1 && Math.abs(b.x - p.x) < 48 && Math.abs(b.y - p.y) < 48) {
          const combo = this.aiKillCombo(p, opp);
          if (combo && this.rng.next() < diff.killChance) {
            inp.x = combo.x; inp.y = combo.y; inp.p = 1;
            if (Math.abs(opp.x - p.x) < 80 && inp.y !== -1) inp.y = -1;
          }
        } else if (p.state === 2) {
          const combo = this.aiKillCombo(p, opp);
          if (combo) { inp.x = combo.x; inp.y = combo.y; }
        }
        return inp;
      }
      if (p.state !== 0) return inp;
      // 2v2 coordination: teammate closer to the landing spot takes it,
      // this player covers home position instead of both chasing.
      if (this.playerCount === 4) {
        const mate = this.players.find(q => q !== p && q.side === p.side && q.active !== false);
        const home = p.side === 0 ? (p.slot === 0 ? 84 : 204) : (p.slot === 0 ? 372 : 492);
        if (mate && mySideLanding && Math.abs(landing - mate.x) + 24 < Math.abs(landing - p.x)
            && Math.abs(b.x - p.x) > 56) {
          if (Math.abs(home - p.x) > 10) inp.x = home > p.x ? 1 : -1;
          return inp;
        }
      }

      let target = landing + (diff.err ? (this.rng.rand() % (diff.err * 2 + 1)) - diff.err : 0);
      if (Math.abs(b.x - p.x) > 100 && Math.abs(b.vx) < bold + 5 && !mySideLanding && p.standby === 0) {
        target = mid;
      } else if (!mySideLanding && p.standby === 0) {
        target = mid;
      }
      const dead = bold + 8 + diff.dead;
      if (Math.abs(target - p.x) > dead) inp.x = target > p.x ? 1 : -1;
      else if (this.rng.rand() % 20 === 0) p.standby = this.rng.rand() % 2;

      // jump
      if (Math.abs(b.vx) < bold + 3 && Math.abs(b.x - p.x) < 32 &&
          b.y > -36 && b.y < 10 * bold + 84 && b.vy > 0 && ballMySide) {
        inp.y = -1;
      }
      // dive
      if (mySideLanding && ballMySide && b.y > 174 &&
          Math.abs(b.x - p.x) > (bold * 5 + 64) * diff.diveMul) {
        inp.x = b.x > p.x ? 1 : -1; inp.p = 1; inp.y = 0;
      }
      return inp;
    }

    aiKillCombo(p, opp) {
      const b = this.ball;
      const yOrder = this.rng.rand() % 2 === 0 ? [-1, 0, 1] : [1, 0, -1];
      for (const xd of [1, 0]) {
        for (const yd of yOrder) {
          const vx = (b.x < this.netX ? 1 : -1) * (Math.abs(xd) + 1) * 10;
          const vy = Math.abs(b.vy) * yd * 2;
          const land = this.simulateSpikeLanding(b.x, b.y, vx, vy);
          const oppSide = p.side === 0 ? land >= this.netX : land < this.netX;
          if (oppSide && Math.abs(land - opp.x) > 64) return { x: xd, y: yd };
        }
      }
      return null;
    }

    // spike landing simulation; net side-bounce deliberately omitted (spec quirk -> AI errors)
    simulateSpikeLanding(x, y, vx, vy) {
      const b = { x, y, vx, vy };
      for (let i = 0; i < 1000; i++) {
        if (b.x + b.vx < 20 || b.x + b.vx > this.courtW) b.vx = -b.vx;
        if (b.y + b.vy < 0) b.vy = 1;
        if (Math.abs(b.x - this.netX) < C.NET_HALF_W && b.y > C.NET_TOP && b.y <= C.NET_TOP_BOTTOM && b.vy > 0) b.vy = -b.vy;
        if (b.y + b.vy > C.BALL_GROUND_Y) return b.x;
        b.y += b.vy; b.x += b.vx; b.vy += 1;
      }
      return b.x;
    }

    // ---- player update ----
    stepPlayer(p, inp) {
      const min = p.side === 0 ? 32 : this.netX + 32;
      const max = p.side === 0 ? this.netX - 32 : this.courtW - 32;
      if (this.gameEnded && p.state === 0) {
        p.state = (this.winner === p.side) ? 5 : 6; p.frame = 0; p.delay = 0;
        if (p.state === 5) this.emit('pipi', { side: p.side });
      }
      if (p.state === 4) {           // lying down lock
        p.lying -= 1;
        if (p.lying < -1) { p.state = 0; p.frame = 0; }
        return;                       // no movement this frame (incl. recovery frame)
      }
      if (p.state === 5 || p.state === 6) {
        p.delay += 1;
        if (p.delay >= 5) { p.delay = 0; if (p.frame < 4) p.frame += 1; }
        return;
      }
      // dive trigger: trigger frame itself does not move
      if (p.state === 0 && inp.x !== 0 && inp.p) {
        p.state = 3; p.divingDir = inp.x; p.vy = C.DIVE_VY; p.frame = 0;
        p.facing = inp.x;
        this.emit('dive', { side: p.side });
        return;
      }
      // power pose
      if (p.state === 1 && inp.p) {
        p.state = 2; p.delay = 5; p.frame = 0;
        this.emit('pika', { side: p.side });
      }
      p.moving = (p.state === 0 && inp.x !== 0) ? inp.x : 0;
      // horizontal
      if (p.state === 3) p.x += p.divingDir * C.DIVE_VX;
      else if (p.state < 3) {
        p.x += inp.x * C.MOVE;
        if (inp.x !== 0) p.facing = inp.x;
      }
      p.x = clamp(p.x, min, max);
      // jump
      if (p.state < 3 && inp.y === -1 && p.y === C.GROUND_Y) { // spec-literal (hold-up re-jumps at y=244 frame)
        p.vy = C.JUMP_VY; p.state = 1; p.frame = 0;
        this.emit('jump', { side: p.side });
      }
      // vertical
      if (p.state === 1 || p.state === 2 || p.state === 3 || p.y < C.GROUND_Y || p.vy !== 0) {
        p.y += p.vy;
        if (p.y < C.GROUND_Y) p.vy += C.GRAVITY;
        else if (p.y > C.GROUND_Y) {
          p.y = C.GROUND_Y; p.vy = 0;
          if (p.state === 3) { p.state = 4; p.lying = 3; p.frame = 0; this.emit('land', { side: p.side }); }
          else { p.state = 0; p.frame = 0; }
        }
      }
      // animation frames
      if (p.state === 0) {
        p.delay += 1;
        if (p.delay > 3) {
          p.delay = 0;
          p.frame += p.armDir;
          if (p.frame >= 4) { p.frame = 4; p.armDir = -1; }
          if (p.frame <= 0) { p.frame = 0; p.armDir = 1; }
        }
      } else if (p.state === 1) {
        p.frame = (p.frame + 1) % 3;
      } else if (p.state === 2) {
        if (p.delay > 0) { p.delay -= 1; p.frame = 0; }
        else {
          p.frame += 1;
          if (p.frame > 4) { p.state = 1; p.frame = 0; }
        }
      }
    }

    stepCollision(p, inp) {
      const b = this.ball;
      const dx = b.x - p.x, dy = b.y - p.y;
      if (Math.abs(dx) <= C.PLAYER_HALF && Math.abs(dy) <= C.PLAYER_HALF) {
        if (p.collision) return false;
        p.collision = true;
        this.rallyHits += 1;
        if (p.state === 2) {
          b.vx = (b.x < this.netX ? 1 : -1) * (Math.abs(inp.x) + 1) * 10;
          b.vy = Math.abs(b.vy) * inp.y * 2;
          b.isPowerHit = true;
          b.punch = { x: b.x, y: b.y, r: 20 };
          this.emit('powerHit', { side: p.side, vx: b.vx, vy: b.vy });
        } else {
          b.vx = trunc(dx / 3);
          if (b.vx === 0) b.vx = (this.rng.rand() % 3) - 1;
          b.vy = -Math.max(Math.abs(b.vy), 15);
          b.isPowerHit = false;
          this.emit('hit', { side: p.side, vx: b.vx, vy: b.vy });
        }
        return true;
      }
      p.collision = false;
      return false;
    }

    // inputs: [{x,y,p},{x,y,p}] human inputs; AI players override inside.
    step(rawInputs) {
      this.events = [];
      this.frame += 1;
      const inputs = this.players.map((_, i) => {
        const r = (rawInputs && rawInputs[i]) || {};
        return { x: clamp(r.x | 0, -1, 1), y: clamp(r.y | 0, -1, 1), p: r.p ? 1 : 0 };
      });

      if (this.phase === 'ready') {
        this.phaseFrame += 1;
        if (this.phaseFrame >= C.READY_FRAMES) { this.phase = 'play'; this.phaseFrame = 0; this.emit('play', {}); }
        return this.events;
      }
      if (this.phase === 'fade') {
        this.phaseFrame += 1;
        if (this.phaseFrame >= C.FADE_FRAMES) this.newRound(this.server);
        return this.events;
      }
      if (this.phase === 'ended') return this.events;

      if (this.phase === 'point') {
        // slow motion: advance physics 1 frame per SLOWMO_DIV ticks, 6 frames
        this.slowCounter += 1;
        if (this.slowCounter % C.SLOWMO_DIV !== 0) return this.events;
        this.phaseFrame += 1;
        this.physicsFrame(inputs, false);
        if (this.phaseFrame >= C.SLOWMO_FRAMES) { this.phase = 'fade'; this.phaseFrame = 0; }
        return this.events;
      }
      if (this.phase === 'gameEnd') {
        this.phaseFrame += 1;
        this.physicsFrame(inputs, false);
        const skip = this.phaseFrame >= C.GAME_END_SKIP_AFTER && inputs.some(i => i.p);
        if (this.phaseFrame >= C.GAME_END_FRAMES || skip) {
          this.phase = 'ended'; this.emit('ended', { winner: this.winner });
        }
        return this.events;
      }
      // play
      const grounded = this.physicsFrame(inputs, true);
      if (grounded) this.onGround();
      return this.events;
    }

    physicsFrame(inputs, scoring) {
      const grounded = this.stepBallWorld(this.ball);
      if (grounded && scoring) this.emit('ground', { x: this.ball.x });
      const eff = this.players.map((p, i) => (p.active !== false && p.isAI) ? this.aiInput(p) : inputs[i]);
      this.players.forEach((p, i) => { if (p.active !== false) this.stepPlayer(p, eff[i]); });
      for (let i = 0; i < this.players.length; i++) { if (this.players[i].active === false) continue; if (this.stepCollision(this.players[i], eff[i])) break; } // one hit per frame, teammates never double-hit
      if (this.ball.punch && this.ball.punch.r > 0) this.ball.punch.r -= 2;
      return grounded;
    }

    onGround() {
      const scorer = this.ball.x < this.netX ? 1 : 0;
      this.lastScorer = scorer;
      if (this.practice) {
        this.emit('practicePoint', { scorer });
        this.server = scorer;
        this.phase = 'point'; this.phaseFrame = 0; this.slowCounter = 0;
        return;
      }
      this.scores[scorer] += 1;
      this.server = scorer;   // scoring side serves next
      this.emit('score', { scorer, scores: this.scores.slice() });
      if (this.scores[scorer] >= this.winScore) {
        this.winner = scorer; this.gameEnded = true;
        this.phase = 'gameEnd'; this.phaseFrame = 0;
        this.emit('win', { winner: scorer, scores: this.scores.slice() });
      } else {
        this.phase = 'point'; this.phaseFrame = 0; this.slowCounter = 0;
      }
    }

    snapshot() {
      return {
        frame: this.frame, phase: this.phase, phaseFrame: this.phaseFrame,
        scores: this.scores.slice(), server: this.server, winner: this.winner,
        lastScorer: this.lastScorer, rallyHits: this.rallyHits,
        ball: { x: this.ball.x, y: this.ball.y, vx: this.ball.vx, vy: this.ball.vy,
                rotation: this.ball.rotation, fineRotation: this.ball.fineRotation,
                prevX: this.ball.prevX, prevY: this.ball.prevY,
                prev2X: this.ball.prev2X, prev2Y: this.ball.prev2Y,
                isPowerHit: this.ball.isPowerHit,
                punch: this.ball.punch ? Object.assign({}, this.ball.punch) : null },
        playerCount: this.playerCount, courtW: this.courtW,
        players: this.players.map(p => ({ side: p.side, slot: p.slot, active: p.active !== false, x: p.x, y: p.y, vy: p.vy, state: p.state,
          frame: p.frame, facing: p.facing, moving: p.moving || 0, divingDir: p.divingDir, boldness: p.boldness })),
      };
    }

    /* Full deterministic state for client-side prediction (V3.3):
       serialize -> restore -> replay unacked inputs == authoritative state. */
    serialize() {
      return {
        frame: this.frame, phase: this.phase, phaseFrame: this.phaseFrame,
        slowCounter: this.slowCounter, scores: this.scores.slice(),
        server: this.server, winner: this.winner, gameEnded: this.gameEnded,
        lastScorer: this.lastScorer, rallyHits: this.rallyHits,
        rngState: this.rng.state, winScore: this.winScore, fps: this.fps,
        practice: this.practice, playerCount: this.playerCount, courtW: this.courtW,
        ball: Object.assign({}, this.ball,
          { punch: this.ball.punch ? Object.assign({}, this.ball.punch) : null }),
        players: this.players.map(p => Object.assign({}, p)),
      };
    }
    restore(s) {
      this.frame = s.frame; this.phase = s.phase; this.phaseFrame = s.phaseFrame;
      this.slowCounter = s.slowCounter; this.scores = s.scores.slice();
      this.server = s.server; this.winner = s.winner; this.gameEnded = s.gameEnded;
      this.lastScorer = s.lastScorer; this.rallyHits = s.rallyHits;
      this.rng.state = s.rngState; this.winScore = s.winScore; this.fps = s.fps;
      this.practice = s.practice; this.playerCount = s.playerCount || s.players.length;
      this.courtW = s.courtW || (this.playerCount === 4 ? 576 : 432); this.netX = this.courtW / 2;
      this.ball = Object.assign({}, s.ball,
        { punch: s.ball.punch ? Object.assign({}, s.ball.punch) : null });
      this.players = s.players.map(p => Object.assign({}, p));
      this.events = [];
      return this;
    }

    hash() {
      const s = [this.frame, this.phase, this.scores.join(','), this.server,
        this.ball.x, this.ball.y, this.ball.vx, this.ball.vy, this.ball.fineRotation,
        this.players.map(p => [p.x, p.y, p.vy, p.state, p.frame].join(',')).join(';'),
        this.rng.state].join('|');
      let h = 2166136261;
      for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
      return (h >>> 0).toString(16).padStart(8, '0');
    }
  }

  return { C, Game, makeRng, DIFFICULTY };
});
