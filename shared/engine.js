// 《東和下樓梯》核心物理引擎（clean-room 重實作）
// 固定 60Hz tick、確定性種子生成、伺服器與單機共用同一引擎。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./config.js'));
  else root.DHEngine = factory(root.DHConfig);
})(typeof self !== 'undefined' ? self : this, function (CFG) {
  'use strict';
  const W = CFG.world.w, H = CFG.world.h, WALL = CFG.world.wall, CEIL = CFG.world.ceilingH;
  const PH = CFG.physics;

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function difficultyAt(floor) {
    for (const d of CFG.difficulty) if (floor <= d.until) return d;
    return CFG.difficulty[CFG.difficulty.length - 1];
  }
  // 可通行驗證：由上一平台出發，玩家以最大水平速度在落下 gap 距離的時間內能到達的水平範圍
  function reachable(prev, next) {
    const gap = next.y - prev.y;
    if (gap <= 0) return true;
    // 落下 gap 所需 tick（v0=0, g）並計入平台上升縮短的相對距離，保守估計
    const t = Math.sqrt(2 * gap / PH.gravity);
    const reach = PH.maxMove * t + CFG.player.w;
    const leftGap = Math.max(0, prev.x - (next.x + next.w));
    const rightGap = Math.max(0, next.x - (prev.x + prev.w));
    return Math.max(leftGap, rightGap) <= reach;
  }

  let platId = 1;
  function createGame(opts) {
    opts = opts || {};
    const seed = (opts.seed != null ? opts.seed : (Math.random() * 0xffffffff)) >>> 0;
    const rng = mulberry32(seed);
    const game = {
      seed, tick: 0, scroll: 0, floor: 1, over: false,
      players: [], platforms: [], events: [],
      maxFloor: opts.maxFloor || 0, // 0=無限；100=百層挑戰
      hpOverride: opts.hp || 0, riseScale: opts.riseScale || 1,
      startedAtTick: 0,
    };
    const names = opts.players && opts.players.length ? opts.players : [{ name: '玩家1', char: 0 }];
    names.slice(0, 6).forEach((p, i) => {
      game.players.push({
        idx: i, name: String(p.name || ('玩家' + (i + 1))).slice(0, 12),
        char: CFG.sanitizeStyle(p.char != null ? p.char : CFG.defaultStyle), // 造型只影響外觀，不影響物理
        x: W / 2 - CFG.player.w / 2 + (i - (names.length - 1) / 2) * 34, y: 214,
        vx: 0, vy: 0, dir: 1, hp: game.hpOverride || CFG.player.startHp,
        alive: true, standing: null, invincible: 0, hurtFlash: 0, healFlash: 0,
        landTick: -99, deathTick: 0, deathCause: '', bestFloor: 1, input: { left: false, right: false },
        ai: !!p.ai,
      });
    });
    // 初始平台：玩家腳下保證一塊普通平台，其後依間距生成到畫面底部以下
    let y = 252;
    game.platforms.push({ id: platId++, type: 'normal', x: W / 2 - 64, y, w: 128, state: 'solid', timer: 0 });
    let prev = game.platforms[0];
    while (y < H + 120) {
      const p = genPlatform(rng, prev, 1);
      game.platforms.push(p); prev = p; y = p.y;
    }
    game._rng = rng; game._lastGen = prev;
    return game;
  }

  function pickType(rng, weights, floor) {
    if (floor <= 1) return 'normal';
    let total = 0; for (const k in weights) total += weights[k];
    let r = rng() * total;
    for (const k in weights) { r -= weights[k]; if (r <= 0) return k; }
    return 'normal';
  }
  function genPlatform(rng, prev, floor) {
    const d = difficultyAt(floor);
    const gap = d.gap[0] + rng() * (d.gap[1] - d.gap[0]);
    const w = Math.round(d.wMin + rng() * (d.wMax - d.wMin));
    // 在可達範圍內取 x（保證可通行路徑）：中心偏移上限
    const t = Math.sqrt(2 * gap / PH.gravity);
    const maxShift = Math.max(30, PH.maxMove * t * 0.82);
    const prevCx = prev.x + prev.w / 2;
    let cx = prevCx + (rng() * 2 - 1) * maxShift;
    cx = Math.max(WALL + w / 2, Math.min(W - WALL - w / 2, cx));
    const p = { id: platId++, type: pickType(rng, d.weights, floor), x: Math.round(cx - w / 2), y: prev.y + gap, w, state: 'solid', timer: 0 };
    if (!reachable(prev, p)) { // 保險：拉回可達範圍
      p.x = Math.max(WALL, Math.min(W - WALL - w, prevCx - w / 2));
    }
    return p;
  }

  function emit(game, type, data) { game.events.push(Object.assign({ tick: game.tick, type }, data || {})); }

  function damage(game, pl, amount, cause) {
    if (!pl.alive || pl.invincible > 0) return false;
    pl.hp -= amount; pl.invincible = PH.invincibleTicks; pl.hurtFlash = 18;
    emit(game, 'hurt', { player: pl.idx, amount, cause, hp: pl.hp });
    if (pl.hp <= 0) kill(game, pl, cause);
    return true;
  }
  function heal(game, pl) {
    if (pl.hp < CFG.player.maxHp) {
      pl.hp = Math.min(CFG.player.maxHp, pl.hp + CFG.hp.normalHeal);
      pl.healFlash = 16; emit(game, 'heal', { player: pl.idx, hp: pl.hp });
    }
  }
  function kill(game, pl, cause) {
    if (!pl.alive) return;
    pl.alive = false; pl.deathTick = game.tick; pl.deathCause = cause; pl.standing = null;
    emit(game, 'death', { player: pl.idx, cause, floor: game.floor });
  }

  function step(game, inputs) {
    if (game.over) return game;
    game.tick++;
    const d = difficultyAt(game.floor);
    const rise = d.rise * game.riseScale;
    game.scroll += rise;
    const newFloor = 1 + Math.floor(game.scroll / CFG.floorPx);
    if (newFloor !== game.floor) {
      game.floor = newFloor;
      emit(game, 'floor', { floor: game.floor });
      if (game.maxFloor && game.floor >= game.maxFloor) { game.over = true; emit(game, 'finish', { floor: game.floor }); }
    }
    // 平台上升 + 易碎倒數
    for (const p of game.platforms) {
      p.y -= rise;
      if (p.type === 'fragile' && p.state === 'cracking') {
        p.timer--;
        if (p.timer <= 0) {
          p.state = 'gone'; emit(game, 'collapse', { plat: p.id });
          for (const pl of game.players) if (pl.standing === p.id) { pl.standing = null; pl.vy = 0; }
        }
      }
    }
    game.platforms = game.platforms.filter(p => p.y > -40 && p.state !== 'gone');
    // 生成新平台（畫面底部以下預生成）
    let last = game.platforms[game.platforms.length - 1];
    while (!last || last.y < H + 120) {
      const base = last || { x: W / 2 - 40, y: H, w: 80 };
      const p = genPlatform(game._rng, base, game.floor);
      game.platforms.push(p); last = p;
    }

    game.players.forEach((pl, i) => {
      if (!pl.alive) return;
      const inp = (inputs && inputs[i]) || pl.input || {};
      pl.bestFloor = Math.max(pl.bestFloor, game.floor);
      if (pl.invincible > 0) pl.invincible--;
      if (pl.hurtFlash > 0) pl.hurtFlash--;
      if (pl.healFlash > 0) pl.healFlash--;

      const standingPlat = pl.standing != null ? game.platforms.find(p => p.id === pl.standing) : null;
      const onGround = !!standingPlat && standingPlat.state !== 'gone';
      // 水平移動
      const accel = PH.moveAccel * (onGround ? 1 : PH.airControl);
      if (inp.left && !inp.right) { pl.vx -= accel; pl.dir = -1; }
      else if (inp.right && !inp.left) { pl.vx += accel; pl.dir = 1; }
      else {
        const dec = onGround ? PH.moveDecel : PH.moveDecel * 0.35;
        if (Math.abs(pl.vx) <= dec) pl.vx = 0; else pl.vx -= Math.sign(pl.vx) * dec;
      }
      pl.vx = Math.max(-PH.maxMove, Math.min(PH.maxMove, pl.vx));
      let dx = pl.vx;
      if (onGround && (standingPlat.type === 'convL' || standingPlat.type === 'convR')) {
        dx += standingPlat.type === 'convL' ? -PH.conveyorSpeed : PH.conveyorSpeed;
      }
      pl.x += dx;
      // 牆壁
      if (pl.x < WALL) { pl.x = WALL; pl.vx = Math.max(0, pl.vx); }
      if (pl.x > W - WALL - CFG.player.w) { pl.x = W - WALL - CFG.player.w; pl.vx = Math.min(0, pl.vx); }

      if (onGround) {
        // 跟隨平台上升；走出邊緣則開始下墜
        pl.y = standingPlat.y - CFG.player.h;
        pl.vy = 0;
        const overlap = pl.x + CFG.player.w > standingPlat.x + 2 && pl.x < standingPlat.x + standingPlat.w - 2;
        if (!overlap) { pl.standing = null; pl.vy = 0.5; }
      } else {
        pl.standing = null;
        const prevBottom = pl.y + CFG.player.h;
        pl.vy = Math.min(PH.maxFall, pl.vy + PH.gravity);
        pl.y += pl.vy;
        const newBottom = pl.y + CFG.player.h;
        if (pl.vy >= 0) {
          // 落地碰撞（掃掠：前一影格腳底在平台上方、本影格穿過平台面）防高速穿透
          let landed = null;
          for (const p of game.platforms) {
            if (p.state === 'gone') continue;
            const overlapX = pl.x + CFG.player.w > p.x + 2 && pl.x < p.x + p.w - 2;
            if (overlapX && prevBottom <= p.y + rise + 1 && newBottom >= p.y) {
              if (!landed || p.y < landed.y) landed = p;
            }
          }
          if (landed) landOn(game, pl, landed);
        }
      }
      // 頂部尖刺
      if (pl.alive && pl.y < CEIL) {
        pl.y = CEIL;
        if (damage(game, pl, CFG.hp.ceilingDamage, 'ceiling')) { pl.vy = 2.2; pl.standing = null; }
        else if (pl.standing != null) { /* 無敵中被平台頂住：推離平台 */ pl.standing = null; pl.vy = 1.5; }
      }
      // 掉出底部
      if (pl.alive && pl.y > H + 10) kill(game, pl, 'fall');
    });

    if (game.players.every(p => !p.alive)) { game.over = true; emit(game, 'gameover', {}); }
    return game;
  }

  function landOn(game, pl, p) {
    pl.y = p.y - CFG.player.h;
    pl.landTick = game.tick;
    emit(game, 'land', { player: pl.idx, platType: p.type });
    if (p.type === 'spike') {
      const hurt = damage(game, pl, CFG.hp.spikeDamage, 'spike');
      pl.vy = PH.spikeBounceVy; pl.standing = null;
      if (!hurt) { /* 無敵中踩刺：仍彈起、不重複扣血 */ }
      return;
    }
    if (p.type === 'spring') {
      heal(game, pl);
      pl.vy = PH.springVy; pl.standing = null;
      emit(game, 'spring', { player: pl.idx });
      return;
    }
    pl.standing = p.id; pl.vy = 0;
    heal(game, pl); // 非刺平台落地回血（僅落地事件）
    if (p.type === 'fragile' && p.state === 'solid') {
      p.state = 'cracking'; p.timer = PH.fragileTicks;
      emit(game, 'crack', { plat: p.id });
    }
  }

  function snapshot(game) {
    return {
      tick: game.tick, floor: game.floor, over: game.over, seed: game.seed,
      platforms: game.platforms.map(p => ({ id: p.id, type: p.type, x: Math.round(p.x), y: Math.round(p.y * 10) / 10, w: p.w, state: p.state, timer: p.timer })),
      players: game.players.map(p => ({
        idx: p.idx, name: p.name, char: p.char, x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10,
        vx: Math.round(p.vx * 100) / 100, vy: Math.round(p.vy * 100) / 100, dir: p.dir, hp: p.hp,
        alive: p.alive, standing: p.standing, invincible: p.invincible, hurtFlash: p.hurtFlash,
        healFlash: p.healFlash, landTick: p.landTick, deathTick: p.deathTick, bestFloor: p.bestFloor, deathCause: p.deathCause,
      })),
      events: game.events.splice(0, game.events.length),
    };
  }
  function ranking(game) {
    return game.players.slice().sort((a, b) =>
      (b.alive - a.alive) || (b.bestFloor - a.bestFloor) || (b.hp - a.hp) || (b.deathTick - a.deathTick)
    ).map((p, i) => ({ rank: i + 1, idx: p.idx, name: p.name, char: p.char, floor: p.bestFloor, hp: p.hp, alive: p.alive, deathCause: p.deathCause, survivalTicks: p.alive ? game.tick : p.deathTick }));
  }

  return { createGame, step, snapshot, ranking, reachable, difficultyAt, mulberry32, CFG };
});
