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
  function difficultyAt(floor, mode) {
    const base = CFG.difficulties[CFG.sanitizeDifficulty(mode)];
    const rise = Math.min(base.maxRise, base.baseRise + Math.max(0, floor - 1) * base.risePerFloor);
    return Object.assign({}, base, { rise });
  }
  // 開局捲速漸進：tick 0 以 startFactor 倍起步，smoothstep 平順加速到 1 倍（正常捲速）。
  // 伺服器權威與單機共用同一曲線（step/snapshot 同源），10 人同步一致；重賽新建 game 重新 ramp。
  function rampFactor(tick) {
    const r = CFG.startRamp;
    if (!r || tick >= r.ticks) return 1;
    const t = Math.max(0, tick) / r.ticks;
    const s = t * t * (3 - 2 * t); // smoothstep：起步與到達正常速度皆無頓挫
    return r.startFactor + (1 - r.startFactor) * s;
  }
  function currentRise(game) {
    return difficultyAt(game.floor, game.difficulty).rise * game.riseScale * rampFactor(game.tick);
  }
  // ===== 地圖生成：每層一個階梯（2026-12-25 比照參考站/原版單平台鏈）=====
  // 使用者指出參考站每層只有一個階梯、我們同列多塊。改為每列恰好一塊平台，
  // 特殊平台（尖刺/輸送帶/彈簧/旋轉）直接在唯一主路線上，以序列約束保證可通行：
  // 尖刺間隔至少 6~8 列（落地回血可補回 -5、不連續必扣血）、尖刺/彈簧/旋轉下一列
  // 必為普通/輸送帶回復列、彈簧彈跳頂點不撞頂刺、旋轉倒數內可離開且多人後到
  // 落地重置倒數+翻完恢復。每列以實際物理模擬驗證（92% 速度、6 tick 反應延遲、
  // 落點留邊距），預生成 20 列連續驗證通過才進入遊戲，視野內平台永不更換。
  const MAPGEN = {
    lookaheadRows: 20,      // 預生成並連續驗證的列數
    minPathRows: 10,        // 多層前瞻至少連續可通行列數
    maxRowRetries: 10,      // 單列候選重抽上限
    maxChunkRetries: 8,     // 整段重生成上限（防無限迴圈）
    reactionTicks: 6,       // 驗證時預留的反應延遲（0.1 秒）
    speedFactor: 0.92,      // 驗證只用 92% 最大速度，保留容錯
    landMargin: 5,          // 落點中心距平台邊緣至少保留 px
    spikeCooldown: { easy: 8, normal: 7, hard: 6 }, // 兩塊尖刺平台之間至少間隔列數（回血補償）
  };
  const PW = CFG.player.w, PHH = CFG.player.h;
  function fallTime(gap, rise) {
    // 相對運動：玩家初速 vy=0.5（走出邊緣）、平台以 rise 上升、重力 g
    const a = PH.gravity / 2, b = rise + 0.5;
    return (-b + Math.sqrt(b * b + 4 * a * Math.max(0, gap))) / (2 * a);
  }
  // 分析式可達（邊緣對邊緣、計入上升與加減速的保守估計；正式判定以模擬為準）
  function reachable(prev, next, rise) {
    const gap = next.y - prev.y;
    if (gap <= 0) return true;
    const t = fallTime(gap, rise == null ? 1.2 : rise);
    const reach = PH.maxMove * 0.88 * t + PW / 2;
    const leftGap = Math.max(0, prev.x - (next.x + next.w));
    const rightGap = Math.max(0, next.x - (prev.x + prev.w));
    return Math.max(leftGap, rightGap) <= reach;
  }

  // 用實際物理模擬一次轉移：玩家站在 fromPlat（startX=落點）、目標列 platforms（含安全平台）。
  // 控制器比照真人：反應延遲後走向出口、自然下墜、空中修正對準安全平台中心；
  // 平台同步上升、輸送帶位移、易碎倒數、彈簧/尖刺彈跳、頂部尖刺與底部死亡全計入。
  // 成功條件：無扣血落上安全平台且落點中心留有邊距。回傳落點供下一列連續驗證。
  function simulateTransition(fromPlat, rowPlatforms, rise, startX) {
    const safe = rowPlatforms.find(p => p.safe) || rowPlatforms[0];
    const gap = safe.y - fromPlat.y;
    // 正規化座標：出發平台放在典型高度，頂部尖刺時限因此真實計入
    const yOff = 300 - fromPlat.y;
    const plats = [{ type: fromPlat.type, x: fromPlat.x, y: fromPlat.y + yOff, w: fromPlat.w, safe: false, from: true, timer: fromPlat.type === 'fragile' ? PH.fragileTicks : fromPlat.type === 'flip' ? PH.flipTicks : 0, gone: false, cracking: fromPlat.type === 'flip' || fromPlat.type === 'fragile' }];
    for (const p of rowPlatforms) plats.push({ type: p.type, x: p.x, y: p.y + yOff, w: p.w, safe: !!p.safe, from: false, timer: 0, gone: false });
    const targetCx = safe.x + safe.w / 2;
    let x = startX != null ? startX : fromPlat.x + fromPlat.w / 2 - PW / 2;
    let y = plats[0].y - PHH, vx = 0, vy = 0;
    let standing = plats[0];
    if (fromPlat.type === 'spike') { vy = PH.spikeBounceVy; standing = null; }
    if (fromPlat.type === 'spring') { vy = PH.springVy; standing = null; }
    const maxVx = PH.maxMove * MAPGEN.speedFactor;
    for (let tick = 0; tick < 300; tick++) {
      for (const p of plats) {
        p.y -= rise;
        if ((p.type === 'fragile' || p.type === 'flip') && p.timer > 0 && p.cracking) { if (--p.timer <= 0) { p.gone = true; if (standing === p) { standing = null; vy = 0; } } }
      }
      const pcx = x + PW / 2;
      // 控制器：站立時走向能落到目標的出口；空中對準目標中心
      let wantVx;
      if (standing && standing.from) {
        // 出口方向固定不翻覆：目標在左/右外側往該側走，目標在正下方往最近邊緣走
        // （舊控制器對準時在邊緣左右翻向、站到被頂刺，圖驗證任意落點會暴露）
        const scx = standing.x + standing.w / 2;
        let dir = targetCx < standing.x ? -1 : targetCx > standing.x + standing.w ? 1 : (pcx <= scx ? -1 : 1);
        // 平台貼牆時該側出口被牆擋住（玩家寬度出不去），改走另一側再空中修正回來
        const canLeft = standing.x - PW + 2 > WALL, canRight = standing.x + standing.w - 2 < W - WALL - PW;
        if (dir < 0 && !canLeft && canRight) dir = 1;
        if (dir > 0 && !canRight && canLeft) dir = -1;
        const edgeCx = dir < 0 ? standing.x : standing.x + standing.w;
        // 慢速靠邊掉落（全速衝出會飛過目標）：接近邊緣減速、保留最小穿越速度
        wantVx = Math.max(-maxVx, Math.min(maxVx, (edgeCx - pcx) / 7 + dir * 1.7
          - (standing.type === 'convL' ? -PH.conveyorSpeed : standing.type === 'convR' ? PH.conveyorSpeed : 0))); // 補償輸送帶推力
      } else {
        // 空中預測修正：依剩餘落下時間算需要的水平速度，對準目標中心
        const dy = Math.max(0, safe.y - (y + PHH));
        const tFall = Math.max(4, dy / 6);
        wantVx = Math.max(-maxVx, Math.min(maxVx, (targetCx - pcx) / tFall * 1.15));
      }
      if (tick >= MAPGEN.reactionTicks) {
        const accel = PH.moveAccel * (standing ? 1 : PH.airControl);
        if (vx < wantVx - 0.25) vx = Math.min(maxVx, vx + accel);
        else if (vx > wantVx + 0.25) vx = Math.max(-maxVx, vx - accel);
        else vx += (wantVx - vx) * 0.4;
      }
      let dx = vx;
      if (standing && (standing.type === 'convL' || standing.type === 'convR')) dx += standing.type === 'convL' ? -PH.conveyorSpeed : PH.conveyorSpeed;
      x += dx;
      if (x < WALL) { x = WALL; vx = Math.max(0, vx); }
      if (x > W - WALL - PW) { x = W - WALL - PW; vx = Math.min(0, vx); }
      if (standing) {
        y = standing.y - PHH; vy = 0;
        const overlap = x + PW > standing.x + 2 && x < standing.x + standing.w - 2;
        if (!overlap) { standing = null; vy = 0.5; }
      } else {
        const prevBottom = y + PHH;
        vy = Math.min(PH.maxFall, vy + PH.gravity);
        y += vy;
        const newBottom = y + PHH;
        if (vy >= 0) {
          let landed = null;
          for (const p of plats) {
            if (p.gone || p.from) continue;
            const overlapX = x + PW > p.x + 2 && x < p.x + p.w - 2;
            if (overlapX && prevBottom <= p.y + rise + 1 && newBottom >= p.y) {
              if (!landed || p.y < landed.y) landed = p;
            }
          }
          if (landed) {
            if (landed.type === 'spike') {
              // 單平台鏈尖刺在主路線上：落地扣血彈起為原版機制，序列約束保證不連續、
              // 前後回復列回血補償；此處驗證彈起位置可銜接下一列（下一列轉移另行模擬）
              const cx2 = x + PW / 2;
              if (cx2 < landed.x + MAPGEN.landMargin || cx2 > landed.x + landed.w - MAPGEN.landMargin)
                return { ok: false, reason: 'edge-landing', tick, landX: x };
              return { ok: true, landX: x, tick, gap, damage: CFG.hp.spikeDamage };
            }
            if (landed.type === 'spring') {
              // 彈簧在主路線上：驗證彈跳頂點不必然撞頂部尖刺，落點銜接下一列另行模擬
              const apexY = landed.y - PHH - (PH.springVy * PH.springVy) / (2 * PH.gravity);
              if (apexY < CEIL + 8) return { ok: false, reason: 'spring-ceiling', tick, landX: x };
              const cx3 = x + PW / 2;
              if (cx3 < landed.x + MAPGEN.landMargin || cx3 > landed.x + landed.w - MAPGEN.landMargin)
                return { ok: false, reason: 'edge-landing', tick, landX: x };
              return { ok: true, landX: x, tick, gap, bounced: true };
            }
            if (landed.safe) {
              const cx = x + PW / 2;
              if (cx < landed.x + MAPGEN.landMargin || cx > landed.x + landed.w - MAPGEN.landMargin)
                return { ok: false, reason: 'edge-landing', tick, landX: x };
              return { ok: true, landX: x, tick, gap };
            }
            // 落上額外平台：站穩後繼續走向安全平台（易碎開始倒數）
            standing = landed; y = landed.y - PHH; vy = 0;
            if (landed.type === 'fragile') { landed.cracking = true; landed.timer = PH.fragileTicks; }
            if (landed.type === 'flip') { landed.cracking = true; landed.timer = PH.flipTicks; }
            continue;
          }
        }
      }
      if (y < CEIL) return { ok: false, reason: 'ceiling', tick };
      if (y > plats[1].y + 140) return { ok: false, reason: 'fell-past', tick };
    }
    return { ok: false, reason: 'timeout', tick: 300 };
  }

  function pickType(rng, weights, weightsScale) {
    let total = 0; const ws = {};
    for (const k in weights) { ws[k] = weights[k] * (k === 'normal' ? 1 : (weightsScale || 1)); total += ws[k]; }
    let r = rng() * total;
    for (const k in ws) { r -= ws[k]; if (r <= 0) return k; }
    return 'normal';
  }
  

  // 生成一列候選：每列恰好一塊階梯平台（單平台鏈），種類依權重+序列約束
  function pickRowType(state, floor, opts) {
    const d = difficultyAt(floor, opts.difficulty);
    if (floor <= 2) return 'normal';
    const prev = state.lastType || 'normal';
    const recoveryOnly = ['spike', 'spring', 'flip'].includes(prev); // 特殊列下一列必回復
    const weights = {};
    for (const k in d.weights) {
      if (opts.disabledTypes && opts.disabledTypes.includes(k)) continue;
      if (recoveryOnly && !['normal', 'convL', 'convR'].includes(k)) continue;
      if (k === 'spike' && (state.sinceSpike == null ? 99 : state.sinceSpike) < MAPGEN.spikeCooldown[d.id]) continue;
      weights[k] = d.weights[k] * (k === 'normal' ? 1 : (opts.weightsScale || 1));
    }
    if (!Object.keys(weights).length) return 'normal';
    return pickType(state.rng, weights, 1);
  }
  function genRowCandidate(state, prevSafe, floor, opts) {
    const rng = state.rng, d = difficultyAt(floor, opts.difficulty);
    const rise = d.rise * (opts.riseScale || 1);
    const gap = d.gap[0] + rng() * (d.gap[1] - d.gap[0]);
    const y = prevSafe.y + gap;
    let w = Math.round(d.wMin + rng() * (d.wMax - d.wMin));
    if ((opts.playerCount || 1) >= 4) w += 8; // 多人同站同一階梯略加寬
    const t = fallTime(gap, rise);
    const maxShift = Math.max(24, prevSafe.w / 2 + PH.maxMove * 0.70 * t + w / 2 - PW / 2 - MAPGEN.landMargin - 20);
    // 變化性：小/中/大偏移混合，方向 60% 延續（避免左右左右固定節奏）
    const u = rng();
    const mag = u < 0.12 ? maxShift * rng() * 0.35 : u < 0.45 ? maxShift * (0.45 + 0.35 * rng()) : maxShift * (0.8 + 0.2 * rng());
    let dir = rng() < 0.6 ? state.lastDir : -state.lastDir;
    const prevCx = prevSafe.x + prevSafe.w / 2;
    if (prevCx < W * 0.28) dir = 1; else if (prevCx > W * 0.72) dir = -1;
    let cx = prevCx + dir * mag;
    cx = Math.max(WALL + w / 2, Math.min(W - WALL - w / 2, cx));
    const type = pickRowType(state, floor, opts);
    const safe = { id: state.nextId++, type, x: Math.round(cx - w / 2), y, w, state: 'solid', timer: 0, safe: true };
    return { y, floor, rise, safe, platforms: [safe], dir };
  }
  function fallbackRow(state, prevSafe, floor, opts) {
    // 備援安全配置：仍隨機偏移（非固定樣板），寬平台、最小間距、普通型
    const rng = state.rng, d = difficultyAt(floor, opts.difficulty);
    const gap = d.gap[0] + rng() * 6;
    const w = d.wMax + ((opts.playerCount || 1) >= 4 ? 8 : 0);
    const prevCx = prevSafe.x + prevSafe.w / 2;
    let cx = prevCx + (rng() * 2 - 1) * 20;
    cx = Math.max(WALL + w / 2, Math.min(W - WALL - w / 2, cx));
    const safe = { id: state.nextId++, type: 'normal', x: Math.round(cx - w / 2), y: prevSafe.y + gap, w, state: 'solid', timer: 0, safe: true };
    return { y: safe.y, floor, rise: d.rise * (opts.riseScale || 1), safe, platforms: [safe], dir: Math.sign(cx - prevCx) || 1, fallback: true };
  }

  // 生成一段（預設 20 列）並連續模擬驗證：同一名模擬玩家帶著落點逐列通過，
  // 全段無扣血才接受；單列失敗重抽、整段失敗重生成，皆有上限防卡死。
  function genChunk(state, startSafe, floorAtY, opts, rowCount) {
    opts = opts || {}; rowCount = rowCount || MAPGEN.lookaheadRows;
    let lastRows = [];
    for (let attempt = 0; attempt <= MAPGEN.maxChunkRetries; attempt++) {
      const rows = []; lastRows = rows;
      let prevSafe = startSafe, landX = state.landX != null ? state.landX : null, okAll = true;
      const savedDir = state.lastDir, savedType = state.lastType, savedSince = state.sinceSpike;
      for (let i = 0; i < rowCount; i++) {
        const floor = floorAtY(prevSafe.y);
        let row = null, sim = null;
        for (let r = 0; r < MAPGEN.maxRowRetries; r++) {
          const cand = genRowCandidate(state, prevSafe, floor, opts);
          sim = simulateTransition(prevSafe, cand.platforms, cand.rise, landX);
          if (sim.ok) { row = cand; break; }
          state.stats.rowRetries++;
        }
        if (!row) {
          row = fallbackRow(state, prevSafe, floor, opts);
          sim = simulateTransition(prevSafe, row.platforms, row.rise, landX);
          state.stats.fallbacks++;
          if (!sim.ok) { // 最後保險：正下方寬平台
            row.safe.x = Math.max(WALL, Math.min(W - WALL - row.safe.w, prevSafe.x + prevSafe.w / 2 - row.safe.w / 2));
            sim = simulateTransition(prevSafe, row.platforms, row.rise, landX);
          }
        }
        if (!sim.ok) { okAll = false; break; }
        state.lastDir = row.dir || state.lastDir;
        state.sinceSpike = row.safe.type === 'spike' ? 0 : (state.sinceSpike == null ? 99 : state.sinceSpike + 1);
        state.lastType = row.safe.type;
        rows.push(row); prevSafe = row.safe; landX = sim.landX;
      }
      if (okAll && rows.length >= Math.min(rowCount, MAPGEN.minPathRows)) {
        state.stats.chunks++;
        state.landX = landX; // 落點延續到下一段，邊界轉移以實際落點驗證
        return rows;
      }
      state.stats.chunkRegens++;
      state.lastDir = savedDir; state.lastType = savedType; state.sinceSpike = savedSince;
    }
    if (!lastRows.length) lastRows = [fallbackRow(state, startSafe, floorAtY(startSafe.y), opts)];
    return lastRows; // 理論上到不了；保留最後一段避免遊戲卡死（stats 會揭露）
  }

  // 獨立地圖生成（壓力測試/重現用）：同 Seed 必產生相同地圖
  function generateMap(seed, rowCount, opts) {
    opts = opts || {};
    const state = { rng: mulberry32(seed >>> 0), nextId: 1, lastDir: 1, lastType: 'normal', sinceSpike: 99, stats: { rowRetries: 0, fallbacks: 0, chunks: 0, chunkRegens: 0 } };
    const startSafe = { id: state.nextId++, type: 'normal', x: W / 2 - 52, y: 252, w: 104, state: 'solid', timer: 0, safe: true };
    const floorStart = opts.floor || 1;
    const floorAtY = y => Math.max(1, Math.floor(floorStart + Math.max(0, y - 252) / CFG.floorPx));
    const rows = [{ y: 252, floor: floorStart, rise: difficultyAt(floorStart, opts.difficulty).rise * (opts.riseScale || 1), safe: startSafe, platforms: [startSafe] }];
    let tail = startSafe;
    while (rows.length - 1 < rowCount) {
      const chunk = genChunk(state, tail, floorAtY, opts, Math.min(MAPGEN.lookaheadRows, rowCount - (rows.length - 1)));
      for (const r of chunk) rows.push(r);
      tail = rows[rows.length - 1].safe;
    }
    return { seed: seed >>> 0, rows, stats: state.stats };
  }

  // 獨立驗證一張地圖：連續模擬（帶落點）+ 可達性圖 BFS 多層路徑
  function validateMap(rows, opts) {
    opts = opts || {};
    const failures = [];
    let landX = null, continuous = 0;
    for (let i = 1; i < rows.length; i++) {
      const sim = simulateTransition(rows[i - 1].safe, rows[i].platforms, rows[i].rise, landX);
      if (!sim.ok) { failures.push({ row: i, floor: rows[i].floor, reason: sim.reason, safe: rows[i].safe, prevSafe: rows[i - 1].safe }); break; }
      landX = sim.landX; continuous++;
    }
    // 可達性圖：節點=平台，邊=模擬可無扣血抵達下一列平台；BFS 最長連續列
    let graphPath = 0;
    if (opts.graph) {
      const reachRows = new Set([0]);
      let frontier = rows[0].platforms.slice();
      for (let i = 1; i < rows.length; i++) {
        const next = [];
        for (const from of frontier) {
          for (const to of rows[i].platforms) {
            let sim = { ok: false };
            for (const fx of [0.25, 0.5, 0.75]) {
              sim = simulateTransition(from, [Object.assign({}, to, { safe: true })], rows[i].rise,
                from.x + from.w * fx - PW / 2);
              if (sim.ok) break;
            }
            if (sim.ok && !next.includes(to)) next.push(to);
          }
        }
        if (!next.length) break;
        reachRows.add(i); frontier = next;
      }
      graphPath = reachRows.size - 1;
    }
    return { ok: failures.length === 0, continuous, graphPath, failures };
  }

  function appendChunk(game, fromSafe, rowCount) {
    const floorAtY = y => Math.max(game.floor, Math.floor(game.floor + Math.max(0, y - H / 2) / CFG.floorPx));
    const rows = genChunk(game._gen, fromSafe, floorAtY, game._genOpts, rowCount || MAPGEN.lookaheadRows);
    for (const r of rows) for (const p of r.platforms) game.platforms.push(p);
    game._gen.tailSafe = rows[rows.length - 1].safe;
    return rows;
  }

  function createGame(opts) {
    opts = opts || {};
    const seed = (opts.seed != null ? opts.seed : (Math.random() * 0xffffffff)) >>> 0;
    const rng = mulberry32(seed);
    const game = {
      seed, tick: 0, scroll: 0, floor: 1, over: false,
      players: [], platforms: [], events: [],
      maxFloor: opts.maxFloor || 0, // 0=無限；100=百層挑戰
      hpOverride: opts.hp || 0, riseScale: opts.riseScale || 1, difficulty: CFG.sanitizeDifficulty(opts.difficulty), disabledTypes: Array.isArray(opts.disabledTypes) ? opts.disabledTypes.filter(t=>['convL','convR','spring','flip'].includes(t)) : [], version: 'ceilfix-ai-20261225',
      startedAtTick: 0,
    };
    const names = (opts.players && opts.players.length ? opts.players : [{ name: '玩家1', char: 0 }]).slice(0, 10);
    // 出生安全（2026-12-25 修復）：舊版出生分散 270px、起始平台僅 104px，
    // 外側玩家下方無平台直接掉落死亡（10人無操作3秒實測56/200死亡）。
    // 改為起始安全平台寬度隨人數放大、全員出生即站在平台上（不加無敵、比照原版）；
    // 起始平台為開局專用寬平台，之後每層一個階梯規則不變。
    const n = names.length;
    const spacing = n > 6 ? 26 : 32;
    const startW = Math.min(W - WALL * 2, Math.max(104, (n - 1) * spacing + CFG.player.w + 36));
    const state = { rng, nextId: 1, lastDir: rng() < 0.5 ? -1 : 1, lastType: 'normal', sinceSpike: 99, stats: { rowRetries: 0, fallbacks: 0, chunks: 0, chunkRegens: 0 } };
    const startSafe = { id: state.nextId++, type: 'normal', x: Math.round(W / 2 - startW / 2), y: 252, w: startW, state: 'solid', timer: 0, safe: true, start: true };
    names.forEach((p, i) => {
      game.players.push({
        idx: i, name: String(p.name || ('玩家' + (i + 1))).slice(0, 12),
        char: CFG.sanitizeStyle(p.char != null ? p.char : CFG.defaultStyle), // 造型只影響外觀，不影響物理
        x: W / 2 - CFG.player.w / 2 + (i - (n - 1) / 2) * spacing, y: startSafe.y - CFG.player.h,
        vx: 0, vy: 0, dir: 1, hp: game.hpOverride || CFG.player.startHp,
        alive: true, standing: startSafe.id, invincible: 0, ceilCd: 0, lastHealId: startSafe.id, hurtFlash: 0, healFlash: 0,
        landTick: 0, deathTick: 0, deathCause: '', bestFloor: 1, input: { left: false, right: false },
        ai: !!p.ai,
      });
    });
    // 初始平台 + 預生成 20 列已驗證地圖（安全主路線，見 MAPGEN）
    game.platforms.push(startSafe);
    game._gen = state;
    game._genOpts = { playerCount: game.players.length, riseScale: Math.min(game.riseScale, 1.5), difficulty: game.difficulty, disabledTypes: game.disabledTypes }; // 驗證上升倍率上限1.5（設計範圍外倍率不致生成卡死）
    appendChunk(game, startSafe);
    return game;
  }

  function emit(game, type, data) { game.events.push(Object.assign({ tick: game.tick, type }, data || {})); }

  function damage(game, pl, amount, cause) {
    if (!pl.alive || pl.invincible > 0) return false;
    pl.hp = Math.max(0, pl.hp - amount); pl.invincible = PH.invincibleTicks; pl.hurtFlash = 18;
    emit(game, 'hurt', { player: pl.idx, amount, cause, hp: pl.hp });
    if (pl.hp <= 0) kill(game, pl, cause);
    return true;
  }
  function heal(game, pl, platId) {
    // 同一平台只回血一次（2026-12-25 修頂刺永生：舊版頂刺彈下後反覆落回同平台
    // 每次 +1、無敵1.5秒又擋下一次頂刺，-5 被回血抵銷、被刺扣血卻不會死）
    if (platId != null && pl.lastHealId === platId) return;
    if (platId != null) pl.lastHealId = platId;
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
    const rise = currentRise(game); game._riseNow = rise; // 含開局 ramp；地圖生成驗證用全速（較嚴格，慢速只更易通行）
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
      if ((p.type === 'fragile' && p.state === 'cracking') || (p.type === 'flip' && p.state === 'flipping')) {
        p.timer--;
        if (p.timer <= 0) {
          p.state = 'gone'; p.timer = PH.flipRestoreTicks; emit(game, p.type === 'flip' ? 'flip' : 'collapse', { plat: p.id });
          for (const pl of game.players) if (pl.standing === p.id) { pl.standing = null; pl.vy = 0; }
        }
      } else if (p.type === 'flip' && p.state === 'gone') {
        // 單平台鏈+10人共用：翻完恢復，後到玩家仍有路線（平台持續上升不會無限等待）
        if (--p.timer <= 0) { p.state = 'solid'; p.timer = 0; emit(game, 'fliprestore', { plat: p.id }); }
      }
    }
    game.platforms = game.platforms.filter(p => p.y > -40 && !(p.state === 'gone' && p.type !== 'flip'));
    // 生成新地圖段：尾端安全平台進入緩衝區前，預生成下一段 20 列並驗證後才加入；
    // 已在玩家視野內的平台永不更換/消失/瞬移。
    // 分小段（3 列）提前在視野外生成驗證，單幀工作量有上限、不卡頓；緩衝維持約 20 列
    if (!game._gen.tailSafe || game._gen.tailSafe.y < H + 760) {
      appendChunk(game, game._gen.tailSafe || game.platforms[game.platforms.length - 1], 3);
    }

    game.players.forEach((pl, i) => {
      if (!pl.alive) return;
      const inp = (inputs && inputs[i]) || pl.input || {};
      pl.bestFloor = Math.max(pl.bestFloor, game.floor);
      if (pl.invincible > 0) pl.invincible--;
      if (pl.ceilCd > 0) pl.ceilCd--;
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
      // 頂部尖刺（2026-12-25 修復：不吃一般無敵、獨立冷卻45tick=0.75秒；
      // 持續被頂住每0.75秒 -5，12HP 約1.5~2.25秒死亡，不再被回血/無敵抵銷成永生）
      if (pl.alive && pl.y < CEIL) {
        pl.y = CEIL;
        if (pl.ceilCd <= 0) {
          pl.ceilCd = 45;
          pl.hp = Math.max(0, pl.hp - CFG.hp.ceilingDamage);
          pl.invincible = Math.max(pl.invincible, PH.invincibleTicks); pl.hurtFlash = 18;
          emit(game, 'hurt', { player: pl.idx, amount: CFG.hp.ceilingDamage, cause: 'ceiling', hp: pl.hp });
          pl.vy = 2.2; pl.standing = null;
          if (pl.hp <= 0) kill(game, pl, 'ceiling');
        } else if (pl.standing != null) { /* 冷卻中被平台頂住：推離平台 */ pl.standing = null; pl.vy = 1.5; }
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
      heal(game, pl, p.id);
      pl.vy = PH.springVy; pl.standing = null;
      emit(game, 'spring', { player: pl.idx });
      return;
    }
    pl.standing = p.id; pl.vy = 0;
    heal(game, pl, p.id); // 非刺平台落地回血（僅落地事件、同一平台只回一次）
    if (p.type === 'fragile' && p.state === 'solid') {
      p.state = 'cracking'; p.timer = PH.fragileTicks;
      emit(game, 'crack', { plat: p.id });
    }
    if (p.type === 'flip' && p.state === 'solid') {
      p.state = 'flipping'; p.timer = PH.flipTicks;
      emit(game, 'flipstart', { plat: p.id });
    } else if (p.type === 'flip' && p.state === 'flipping') {
      p.timer = PH.flipTicks; // 後到玩家落地重置倒數，避免第一人觸發害後面的人無路
    }
  }

  function snapshot(game) {
    return {
      tick: game.tick, scroll: Math.round(game.scroll*10)/10, floor: game.floor, over: game.over, seed: game.seed, difficulty: game.difficulty, rise: currentRise(game), ramp: Math.round(rampFactor(game.tick) * 1000) / 1000, genStats: game._gen ? game._gen.stats : null,
      platforms: game.platforms.map(p => ({ id: p.id, type: p.type, x: Math.round(p.x), y: Math.round(p.y * 10) / 10, w: p.w, state: p.state, timer: p.timer, safe: !!p.safe })),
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

  return { createGame, step, snapshot, ranking, reachable, difficultyAt, rampFactor, currentRise, mulberry32, generateMap, validateMap, simulateTransition, MAPGEN, CFG };
});
