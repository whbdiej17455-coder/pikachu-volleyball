// 《東和下樓梯》AI 個性系統（2026-12-25 使用者：AI改聰明、不要都不走、
// 不要一直被刺、每個AI不同思想、不要都走同一邊）
// 9 種個性依席位輪替：反應延遲/失誤率/離開時機/速度/左右偏好/特殊平台偏好皆不同，
// 同場 AI 不整齊劃一。共同底線：主動找下一階、避尖刺列、被推近頂刺優先向下逃、
// 受傷後立刻離開、最低難度也不站著不動等死。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./config.js'));
  else root.DHAI = factory(root.DHConfig);
})(typeof self !== 'undefined' ? self : this, function (CFG) {
  const CEIL = CFG.world.ceilingH, PW = CFG.player.w, PH = CFG.physics;

  // leaveSec: 平台被推到頂刺前幾秒就離開（越大越早下）；waitAlign: 等目標對齊程度
  // speed: 目標水平速度；side: -1左派/+1右派/0看平台；react: 決策間隔tick；
  // mistake: 每次決策失誤率（短暫走反/停頓）；special: 特殊平台偏好（負=愛走）
  const PERSONALITIES = [
    { id: 'cautious',  name: '謹慎型', leaveSec: 2.6, speed: 3.1, delay: 0, side: 0,  react: 4,  mistake: 0.03, special: 60,  spikeAverse: 900 },
    { id: 'sprinter',  name: '衝刺型', leaveSec: 1.4, speed: 3.3, delay: 0, side: 0,  react: 3,  mistake: 0.08, special: 0,   spikeAverse: 500 },
    { id: 'steady',    name: '穩健型', leaveSec: 1.9, speed: 2.5, delay: 16, side: 0,  react: 8,  mistake: 0.02, special: 40,  spikeAverse: 800 },
    { id: 'adventurer',name: '冒險型', leaveSec: 1.5, speed: 3.1, delay: 4, side: 0,  react: 4,  mistake: 0.10, special: -120,spikeAverse: 350 },
    { id: 'leftist',   name: '左派',   leaveSec: 1.8, speed: 2.9, delay: 6, side: -1, react: 5,  mistake: 0.05, special: 20,  spikeAverse: 700 },
    { id: 'rightist',  name: '右派',   leaveSec: 1.8, speed: 2.9, delay: 6, side: 1,  react: 5,  mistake: 0.05, special: 20,  spikeAverse: 700 },
    { id: 'springer',  name: '彈簧派', leaveSec: 1.7, speed: 3.0, delay: 4, side: 0,  react: 4,  mistake: 0.06, special: -160,spikeAverse: 650 },
    { id: 'survivor',  name: '保命型', leaveSec: 2.3, speed: 2.8, delay: 2, side: 0,  react: 5,  mistake: 0.01, special: 90,  spikeAverse: 1200 },
    { id: 'random',    name: '隨機型', leaveSec: 1.6, speed: 3.0, delay: 10, side: 0,  react: 7,  mistake: 0.14, special: -30, spikeAverse: 450 },
  ];
  function personalityOf(idx) { return PERSONALITIES[((idx % PERSONALITIES.length) + PERSONALITIES.length) % PERSONALITIES.length]; }

  // 確定性 RNG（同 seed 同行為、可重現驗證；不同 AI 不同序列）
  function rngOf(game, pl) {
    if (!pl._aiRngState) pl._aiRngState = ((game.seed || 1) ^ (0x9e3779b9 * (pl.idx + 1))) >>> 0;
    pl._aiRngState = (pl._aiRngState * 1664525 + 1013904223) >>> 0;
    return pl._aiRngState / 4294967296;
  }

  function typeScore(p, per) {
    if (p.type === 'spike') return per.spikeAverse;
    if (p.type === 'spring') return per.id === 'springer' || per.id === 'adventurer' ? per.special : 30;
    if (p.type === 'flip') return per.id === 'adventurer' ? -40 : 70;
    if (p.type === 'convL' || p.type === 'convR') return per.id === 'adventurer' ? -20 : 35;
    return 0;
  }

  // 預測從 (cx, feetY) 以 vx 下墜、平台以 rise 上升，落到 p 的時間與落點偏差
  function landingMiss(cx, feetY, vx, vy, p, rise) {
    const dy = p.y - feetY;
    if (dy < -30) return null;
    // 相對接近速度：重力下墜 + 平台上升
    let t = 0, y = feetY, v = vy, py = p.y;
    for (t = 0; t < 240; t++) {
      v = Math.min(PH.maxFall, v + PH.gravity); y += v; py -= rise;
      if (v >= 0 && y >= py) break;
    }
    const landCx = cx + vx * t;
    const miss = Math.max(0, Math.abs(landCx - (p.x + p.w / 2)) - p.w / 2 + 4);
    return { t, miss, landCx };
  }

  // 兩段出口速度：離邊緣遠全速走、近邊緣減速到落點速度（不衝過目標）
  function exitSpeed(pl, standing, target, side, per, rise) {
    const cx = pl.x + PW / 2;
    const edgeX = side < 0 ? standing.x : standing.x + standing.w;
    const edgeDist = Math.abs(edgeX - cx);
    if (!target || edgeDist > 15) return side * per.speed;
    const lm = landingMiss(edgeX, standing.y, 0, 0.5, target, rise);
    const t = lm ? Math.max(8, lm.t) : 14;
    const want = ((target.x + target.w / 2) - edgeX) / t;
    const v = Math.max(-2.6, Math.min(2.6, want)) + side * 0.8;
    return Math.abs(v) < 1.7 ? side * 1.7 : v; // 最低出口速度，不在邊緣慢爬被推到頂刺
  }

  function aiInput(game, pl) {
    if (!pl.alive) return { left: false, right: false };
    const per = personalityOf(pl.idx);
    // 難度縮放：簡單 AI 反應慢/失誤多但仍主動走；困難更銳利
    const diffScale = game.difficulty === 'easy' ? { react: 1.6, mistake: 1.8 }
      : game.difficulty === 'hard' ? { react: 0.6, mistake: 0.5 } : { react: 1, mistake: 1 };
    const cx = pl.x + PW / 2, feetY = pl.y + CFG.player.h;
    const rise = game._riseNow || 1.85;
    const standing = game.platforms.find(p => p.id === pl.standing);
    const emergency = pl.y < CEIL + 70 || pl.hurtFlash > 0 ||
      (standing && standing.type === 'flip' && standing.state === 'flipping');

    // 決策節流（反應延遲）：非緊急時沿用上一決策；緊急立刻重決策
    if (!emergency && pl._aiNextTick && game.tick < pl._aiNextTick && pl._aiDesiredVx != null) {
      return { left: pl.vx > pl._aiDesiredVx + 0.25, right: pl.vx < pl._aiDesiredVx - 0.25 };
    }
    pl._aiNextTick = game.tick + Math.max(1, Math.round(per.react * diffScale.react));

    let desiredVx = 0;
    if (standing && standing.state !== 'gone') {
      // 站立：找下方目標列（避尖刺；尖刺列跳過瞄下一列）
      const below = game.platforms
        .filter(p => p.y > standing.y + 12 && p.state !== 'gone')
        .sort((a, b) => a.y - b.y).slice(0, 4);
      let target = null, best = 1e18;
      for (const p of below) {
        const dy = p.y - standing.y;
        const horiz = Math.abs((p.x + p.w / 2) - cx);
        const score = dy * 0.6 + horiz * 0.8 + typeScore(p, per) + (per.id === 'random' ? rngOf(game, pl) * 60 : 0);
        if (score < best) { best = score; target = p; }
      }
      // 離開時機：平台推到頂刺剩餘秒數 vs 個性 leaveSec；穩健型等目標較對齊但不逾時
      const secToCeil = Math.max(0, (standing.y - CFG.player.h - CEIL) / Math.max(0.3, rise)) / 60;
      if (pl._aiStandPlat !== standing.id) { pl._aiStandPlat = standing.id; pl._aiStandTick = game.tick; }
      const waitDelay = !emergency && standing.y > 190 && (game.tick - (pl._aiStandTick || 0)) < (per.delay || 0);
      const urgent = emergency || secToCeil < per.leaveSec || standing.type === 'flip' ||
        standing.type === 'convL' || standing.type === 'convR';
      if (!target) {
        desiredVx = per.side !== 0 ? per.side * per.speed : (cx < CFG.world.w / 2 ? per.speed : -per.speed);
      } else if (waitDelay) {
        // 個性等待（穩健型等平台）：往目標方向靠攏，不站著不動；上半畫面不等待
        desiredVx = Math.sign((target.x + target.w / 2) - cx) * per.speed * 0.6;
      } else {
        // 選離開邊：左右出口落點評分 + 左右偏好（緊急時偏好讓位給安全）
        // 承諾機制：同一平台選定出口後不翻邊（舊AI左右翻決策騎平台到頂刺）
        if (pl._aiCommitPlat === standing.id && pl._aiExitSide && !emergency) {
          desiredVx = exitSpeed(pl, standing, target, pl._aiExitSide, per, rise);
        } else {
        let bestSide = 1; best = 1e18;
        for (const side of [-1, 1]) {
          const edgeX = side < 0 ? standing.x - 2 : standing.x + standing.w + 2;
          const walkDist = Math.abs(edgeX - cx);
          const lm = landingMiss(edgeX, standing.y, side * per.speed * 0.8, 0.5, target, rise);
          let score = (lm ? lm.miss * 4 + lm.t * 0.4 : 400) + walkDist * (urgent ? 1.6 : 1.0);
          if (per.side === side && !emergency) score -= 55; // 左派/右派偏好
          if (per.id === 'random') score += rngOf(game, pl) * 70;
          if (score < best) { best = score; bestSide = side; }
        }
        desiredVx = exitSpeed(pl, standing, target, bestSide, per, rise);
        pl._aiExitSide = bestSide; pl._aiCommitPlat = standing.id;
        }
      }
      // 輸送帶：逆帶或順勢離開，不被帶著走
      if (standing.type === 'convL' || standing.type === 'convR') {
        const belt = standing.type === 'convL' ? -PH.conveyorSpeed : PH.conveyorSpeed;
        desiredVx = (desiredVx || -belt) - belt * 0.6;
      }
    } else {
      // 空中（含彈簧/尖刺彈起）：選落點平台，尖刺強避、瞄尖刺列下方
      let target = null, best = 1e18;
      for (const p of game.platforms) {
        if (p.state === 'gone') continue;
        const dy = p.y - feetY;
        if (dy < 6) continue;
        const lm = landingMiss(cx, feetY, pl.vx, pl.vy, p, rise);
        if (!lm) continue;
        const score = lm.miss * 4 + dy * (pl.y < 210 ? -0.12 : 0.18) + typeScore(p, per) // 上半畫面偏好落更深列、搶下降速度 + (per.id === 'random' ? rngOf(game, pl) * 50 : 0);
        if (score < best) { best = score; target = p; }
      }
      if (target) {
        const dy = Math.max(0, target.y - feetY);
        const tLand = Math.max(5, (-pl.vy + Math.sqrt(pl.vy * pl.vy + 2 * PH.gravity * dy)) / PH.gravity);
        // 落點瞄準靠近下一列方向的邊緣，落地少走路、立刻再下
        const nextBelow = game.platforms.filter(q => q.y > target.y + 12 && q.state !== 'gone' && q.type !== 'spike')
          .sort((a, b) => a.y - b.y)[0];
        const aimOff = nextBelow ? Math.sign((nextBelow.x + nextBelow.w / 2) - (target.x + target.w / 2)) * Math.max(0, target.w / 2 - 16) : 0;
        desiredVx = Math.max(-3.3, Math.min(3.3, ((target.x + target.w / 2 + aimOff) - cx) / tLand * 1.45));
        if (per.side !== 0 && !emergency && Math.abs(desiredVx) < 0.6) desiredVx += per.side * 0.5;
      } else {
        desiredVx = per.side !== 0 ? per.side * per.speed * 0.7 : 0;
      }
    }

    // 失誤：短暫走反/停頓（緊急時不失誤，保命優先）
    if (!emergency && rngOf(game, pl) < per.mistake * diffScale.mistake) {
      desiredVx = rngOf(game, pl) < 0.5 ? 0 : -desiredVx * 0.7;
    }
    pl._aiDesiredVx = desiredVx;
    const input = { left: pl.vx > desiredVx + 0.25, right: pl.vx < desiredVx - 0.25 };
    return input;
  }

  return { aiInput, PERSONALITIES, personalityOf };
});
