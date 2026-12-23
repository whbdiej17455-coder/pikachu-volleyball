'use strict';
/* Program-drawn pixel art (clean-room): no sprites/assets copied.
   drawScene(ctx, snap, opts) — ctx is a Canvas2D-like context, 432x304 logic. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PikaRender = factory();
})(typeof self !== 'undefined' ? self : this, function () {

  const DIGITS = {
    '0': ['01110','10001','10011','10101','11001','10001','01110'],
    '1': ['00100','01100','00100','00100','00100','00100','01110'],
    '2': ['01110','10001','00001','00010','00100','01000','11111'],
    '3': ['11111','00010','00100','00010','00001','10001','01110'],
    '4': ['00010','00110','01010','10010','11111','00010','00010'],
    '5': ['11111','10000','11110','00001','00001','10001','01110'],
    '6': ['00110','01000','10000','11110','10001','10001','01110'],
    '7': ['11111','00001','00010','00100','01000','01000','01000'],
    '8': ['01110','10001','10001','01110','10001','10001','01110'],
    '9': ['01110','10001','10001','01111','00001','00010','01100'],
  };
  function rect(ctx, x, y, w, h, c) { ctx.fillStyle = c; ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }
  function digit(ctx, d, x, y, s, c, shadow) {
    const g = DIGITS[d]; if (!g) return;
    for (let r = 0; r < 7; r++) for (let col = 0; col < 5; col++) if (g[r][col] === '1') {
      if (shadow) rect(ctx, x + col * s + 2, y + r * s + 2, s, s, shadow);
      rect(ctx, x + col * s, y + r * s, s, s, c);
    }
  }
  function score(ctx, n, x, y) {
    const s = 5; // digit ~25x35, close to original 32x32 board
    if (n >= 10) { digit(ctx, String(Math.floor(n / 10)), x, y, s, '#fff', '#204060'); digit(ctx, String(n % 10), x + 30, y, s, '#fff', '#204060'); }
    else digit(ctx, String(n), x + 30, y, s, '#fff', '#204060');
  }
  function text(ctx, str, x, y, size, color, align) {
    ctx.fillStyle = color; ctx.font = 'bold ' + size + 'px "Noto Sans TC", sans-serif';
    ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(str, x, y);
  }
  function outlined(ctx, str, x, y, size, color) {
    ctx.font = 'bold ' + size + 'px "Noto Sans TC", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(20,40,80,.85)';
    ctx.strokeText(str, x, y); ctx.fillStyle = color; ctx.fillText(str, x, y);
  }

  // clouds: own visual RNG state passed in opts.clouds [{x,y,v,size}]
  function drawBackground(ctx, t, clouds) {
    const bands = ['#3aa7e8','#45b2ec','#55bdf0','#6cc8f4','#84d2f7','#9fdcfa'];
    bands.forEach((c, i) => rect(ctx, 0, i * 32, 432, 32, c));
    // sun
    ctx.fillStyle = '#fff3a0'; ctx.beginPath(); ctx.arc(306, 34, 17, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffe45e'; ctx.beginPath(); ctx.arc(306, 34, 13, 0, 7); ctx.fill();
    // clouds
    (clouds || []).forEach(cl => {
      const w = 48 + cl.size, x = cl.x, y = cl.y;
      ctx.fillStyle = 'rgba(255,255,255,.95)';
      [[0,8,w,12],[8,2,w-20,10],[16,-4,w-34,10]].forEach(r => ctx.fillRect(Math.round(x+r[0]), Math.round(y+r[1]), Math.round(r[2]), r[3]));
      rect(ctx, x + 4, y + 18, w - 8, 3, 'rgba(190,225,245,.9)');
    });
    // distant mountain (snow cap) left, hills
    ctx.fillStyle = '#5b8fd6';
    ctx.beginPath(); ctx.moveTo(8, 196); ctx.lineTo(78, 118); ctx.lineTo(148, 196); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(60, 138); ctx.lineTo(78, 118); ctx.lineTo(96, 138); ctx.lineTo(86, 132); ctx.lineTo(78, 140); ctx.lineTo(69, 132); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#6fae6f';
    ctx.beginPath(); ctx.moveTo(250, 198); ctx.lineTo(330, 150); ctx.lineTo(432, 198); ctx.closePath(); ctx.fill();
    // sea
    rect(ctx, 0, 192, 432, 56, '#1e7fc4');
    rect(ctx, 0, 192, 432, 6, '#3fa8dd');
    for (let i = 0; i < 27; i++) {
      const wx = i * 16 + ((t * 1 + i * 7) % 8);
      const wy = 202 + ((i * 13 + Math.floor(t / 6)) % 34);
      rect(ctx, wx, wy, 9, 2, 'rgba(255,255,255,.75)');
    }
    // beach: red clay line, white line, yellow sand (original layout rows)
    rect(ctx, 0, 248, 432, 16, '#c95f3d');
    rect(ctx, 0, 248, 432, 3, '#e07a52');
    rect(ctx, 0, 264, 432, 8, '#f4f0e6');
    rect(ctx, 0, 272, 432, 32, '#f2d06b');
    rect(ctx, 0, 272, 432, 4, '#f8e08a');
    for (let i = 0; i < 60; i++) rect(ctx, (i * 73) % 432, 278 + (i * 29) % 24, 3, 2, 'rgba(190,150,60,.55)');
    // court side lines
    rect(ctx, 24, 248, 4, 40, 'rgba(255,255,255,.85)');
    rect(ctx, 404, 248, 4, 40, 'rgba(255,255,255,.85)');
  }

  function drawNet(ctx) {
    // mesh
    ctx.strokeStyle = 'rgba(240,248,255,.8)'; ctx.lineWidth = 1;
    for (let x = 208; x <= 224; x += 4) { ctx.beginPath(); ctx.moveTo(x + .5, 184); ctx.lineTo(x + .5, 272); ctx.stroke(); }
    for (let y = 188; y <= 272; y += 6) { ctx.beginPath(); ctx.moveTo(208, y + .5); ctx.lineTo(224, y + .5); ctx.stroke(); }
    rect(ctx, 206, 184, 2, 92, '#7a4a2b'); rect(ctx, 224, 184, 2, 92, '#7a4a2b');
    // red top band + cap (original: top sprite at y176, 8px wide post)
    rect(ctx, 204, 176, 24, 9, '#e23b3b');
    rect(ctx, 204, 176, 24, 3, '#ff7a6b');
    rect(ctx, 212, 185, 8, 91, 'rgba(122,74,43,.35)');
  }

  function shadow(ctx, x, yGround, w) {
    ctx.fillStyle = 'rgba(90,60,20,.35)';
    ctx.beginPath(); ctx.ellipse(x, 273, w, 5, 0, 0, 7); ctx.fill();
  }

  // Pixel character drawn with rects in a 64x64 box centred at (cx,cy).
  // facing: 1 right / -1 left. pose from state 0..6 + frame.
  function drawPlayer(ctx, p, opts) {
    opts = opts || {};
    const cx = Math.round(p.x), cy = Math.round(p.y);
    const f = (p.state === 3 || p.state === 4) ? (p.divingDir || p.facing || 1) : (p.facing || 1);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(f, 1);
    if (p.state === 3) ctx.rotate(0.5);
    if (p.state === 4) { ctx.rotate(1.25); ctx.translate(0, 6); }
    const Y = '#ffd83d', YD = '#f0b429', BK = '#26221f', RD = '#e23b3b', WH = '#fff', BR = '#8a5a2b';
    const fr = p.frame || 0;
    const bob = p.state === 0 ? [0,-1,-2,-1,0][fr] : 0;
    const legSwing = p.state === 0 ? [0,3,0,-3,0][fr] : 0;
    const armSwing = p.state === 0 ? [0,-3,0,3,0][fr] : 0;
    // tail (lightning) behind, left side
    const tw = p.state === 5 ? Math.sin(fr * 1.6) * 3 : 0;
    rect(ctx, -30, 2 + tw, 12, 7, YD); rect(ctx, -24, -6 + tw, 9, 9, Y);
    rect(ctx, -30, -16 + tw, 12, 11, Y); rect(ctx, -19, 6 + tw, 8, 6, BR);
    // feet
    if (p.state === 1 || p.state === 2) {
      rect(ctx, -14, 24, 13, 6, YD); rect(ctx, 4, 26, 13, 6, YD);
    } else if (p.state === 5) {
      rect(ctx, -15, 25, 13, 6, YD); rect(ctx, 5, 25, 13, 6, YD);
    } else {
      rect(ctx, -16 + legSwing, 26, 14, 6, YD); rect(ctx, 4 - legSwing, 26, 14, 6, YD);
    }
    // body
    rect(ctx, -16, 2 + bob, 32, 26, Y);
    rect(ctx, -16, 22 + bob, 32, 6, YD);
    rect(ctx, -8, 8 + bob, 18, 16, '#ffe873');
    // back stripes
    rect(ctx, -16, 6 + bob, 7, 4, BR); rect(ctx, -16, 14 + bob, 7, 4, BR);
    // arms by pose
    if (p.state === 2) {           // spike: front arm up-forward
      rect(ctx, 10, -26, 8, 24, Y); rect(ctx, 8, -30, 12, 8, YD);
      rect(ctx, -20, -2, 8, 16, Y);
    } else if (p.state === 1) {    // jump: arms up
      rect(ctx, 12, -18, 8, 18, Y); rect(ctx, -20, -14, 8, 16, Y);
    } else if (p.state === 3) {    // dive: arms forward
      rect(ctx, 14, -4, 18, 8, Y); rect(ctx, 28, -6, 8, 10, YD);
    } else if (p.state === 5) {    // win: both up, bounce
      const b2 = [0,-4,-6,-4,0][fr];
      rect(ctx, 12, -22 + b2, 8, 20, Y); rect(ctx, -20, -22 + b2, 8, 20, Y);
    } else if (p.state === 6) {    // lose: droop
      rect(ctx, 12, 8, 8, 16, YD); rect(ctx, -20, 8, 8, 16, YD);
    } else {
      rect(ctx, 13, 6 + armSwing, 8, 15, Y); rect(ctx, -21, 6 - armSwing, 8, 15, Y);
    }
    // ears
    const droop = p.state === 6 ? 8 : 0;
    ctx.save(); ctx.translate(-10, -18 + bob); ctx.rotate(-0.55 + droop * 0.04);
    rect(ctx, -4, -26, 9, 28, Y); rect(ctx, -4, -26, 9, 11, BK); ctx.restore();
    ctx.save(); ctx.translate(12, -18 + bob); ctx.rotate(0.5 + droop * 0.05);
    rect(ctx, -4, -26, 9, 28, Y); rect(ctx, -4, -26, 9, 11, BK); ctx.restore();
    // head
    rect(ctx, -17, -22 + bob, 36, 28, Y);
    rect(ctx, -17, -22 + bob, 36, 5, '#ffe873');
    // cheek
    ctx.fillStyle = RD; ctx.beginPath(); ctx.arc(14, -1 + bob, 5, 0, 7); ctx.fill();
    ctx.fillStyle = '#ff8a7a'; ctx.beginPath(); ctx.arc(12, -3 + bob, 2, 0, 7); ctx.fill();
    // eye / mouth
    if (p.state === 6) {
      rect(ctx, 4, -13 + bob, 7, 2, BK); rect(ctx, 6, -11 + bob, 2, 4, BK);
      rect(ctx, 8, 2 + bob, 7, 2, BK);
    } else if (p.state === 5) {
      rect(ctx, 3, -14 + bob, 8, 3, BK);
      ctx.fillStyle = '#8a3b2b'; ctx.beginPath(); ctx.arc(10, 0 + bob, 4, 0, 7); ctx.fill();
    } else {
      ctx.fillStyle = BK; ctx.beginPath(); ctx.arc(8, -12 + bob, 4, 0, 7); ctx.fill();
      ctx.fillStyle = WH; ctx.beginPath(); ctx.arc(9, -14 + bob, 2, 0, 7); ctx.fill();
      rect(ctx, 15, -6 + bob, 3, 2, BK);
      if (p.state === 2 || p.state === 3) { ctx.fillStyle = '#8a3b2b'; ctx.beginPath(); ctx.arc(11, 1 + bob, 3, 0, 7); ctx.fill(); }
      else rect(ctx, 8, 1 + bob, 7, 2, BK);
    }
    ctx.restore();
    if (opts.marker) {
      ctx.fillStyle = '#e23b3b';
      ctx.beginPath(); ctx.moveTo(cx - 7, cy - 52); ctx.lineTo(cx + 7, cy - 52); ctx.lineTo(cx, cy - 42); ctx.closePath(); ctx.fill();
    }
    if (opts.name) outlined(ctx, opts.name, cx, cy - 58, 11, '#ffffff');
  }

  function drawBall(ctx, b, ghost) {
    const x = Math.round(b.x), y = Math.round(b.y), r = 20;
    ctx.save();
    if (ghost) ctx.globalAlpha = ghost;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.clip();
    rect(ctx, x - r, y - r, r * 2, r, '#e23b3b');
    rect(ctx, x - r, y, r * 2, r, '#f7f7f7');
    const rot = (b.rotation || 0) * 0.5;
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    rect(ctx, -r, -3, r * 2, 6, '#26221f');
    ctx.restore();
    ctx.fillStyle = '#26221f'; ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, 4.5, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.beginPath(); ctx.arc(x - 8, y - 11, 5, 0, 7); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(38,34,31,.8)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, r - 1, 0, 7); ctx.stroke();
  }

  function drawScene(ctx, snap, opts) {
    opts = opts || {};
    const t = opts.tick || 0;
    drawBackground(ctx, t, opts.clouds);
    // shadows (fixed y=273, follow x)
    snap.players.forEach(p => shadow(ctx, p.x, 273, 26));
    shadow(ctx, snap.ball.x, 273, 16);
    snap.players.forEach((p, i) => drawPlayer(ctx, p, {
      marker: opts.markerSide === i,
      name: opts.names ? opts.names[i] : null,
    }));
    // power-hit afterimages: hyper at prev, trail at prev2
    if (snap.ball.isPowerHit) {
      drawBall(ctx, { x: snap.ball.prev2X, y: snap.ball.prev2Y, rotation: snap.ball.rotation }, 0.25);
      drawBall(ctx, { x: snap.ball.prevX, y: snap.ball.prevY, rotation: snap.ball.rotation }, 0.5);
    }
    drawBall(ctx, snap.ball);
    drawNet(ctx);
    // punch ring
    if (snap.ball.punch && snap.ball.punch.r > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(snap.ball.punch.x, snap.ball.punch.y, 22 - snap.ball.punch.r / 2, 0, 7); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,210,60,.9)';
      ctx.beginPath(); ctx.arc(snap.ball.punch.x, snap.ball.punch.y, 14 - snap.ball.punch.r / 3, 0, 7); ctx.stroke();
    }
    // score boards (original positions, dark plate for readability)
    rect(ctx, 8, 6, 72, 44, 'rgba(18,52,94,.55)');
    rect(ctx, 348, 6, 72, 44, 'rgba(18,52,94,.55)');
    score(ctx, snap.scores[0], 14, 10);
    score(ctx, snap.scores[1], 354, 10);
    // serve indicator
    const sx = snap.server === 0 ? 44 : 388;
    ctx.fillStyle = '#ffe45e';
    ctx.beginPath(); ctx.moveTo(sx - 6, 52); ctx.lineTo(sx + 6, 52); ctx.lineTo(sx, 60); ctx.closePath(); ctx.fill();

    if (snap.phase === 'ready' && Math.floor(snap.phaseFrame / 5) % 2 === 0) {
      outlined(ctx, 'READY', 216, 50, 26, '#ffe45e');
    }
    if (snap.phase === 'point' || snap.phase === 'fade') {
      outlined(ctx, '得分！', 216, 66, 30, '#ffffff');
    }
    if (snap.phase === 'gameEnd' || snap.phase === 'ended') {
      const w = opts.names && opts.names[snap.winner] ? opts.names[snap.winner] : (snap.winner === 0 ? '1P' : '2P');
      outlined(ctx, w + ' 獲勝！', 216, 60, 34, '#ffe45e');
      outlined(ctx, snap.scores[0] + ' - ' + snap.scores[1], 216, 96, 22, '#ffffff');
    }
    if (opts.banner) outlined(ctx, opts.banner, 216, opts.bannerY || 120, opts.bannerSize || 24, '#ffffff');
    if (opts.fadeAlpha) rect(ctx, 0, 0, 432, 304, 'rgba(0,0,0,' + opts.fadeAlpha + ')');
  }

  function drawMenu(ctx, opts) {
    opts = opts || {};
    const snap = opts.snap || {
      players: [{ x: 108, y: 244, state: 0, frame: (opts.tick || 0) % 5, facing: 1 },
                { x: 324, y: 244, state: 0, frame: ((opts.tick || 0) + 2) % 5, facing: -1 }],
      ball: { x: 216, y: 120 + Math.sin((opts.tick || 0) / 8) * 14, rotation: 0, isPowerHit: false, punch: null },
      scores: [0, 0], server: 0, phase: 'menu', phaseFrame: 0, winner: -1,
    };
    drawScene(ctx, snap, { tick: opts.tick, clouds: opts.clouds });
    outlined(ctx, '皮卡丘排球', 216, 44, 40, '#ffe45e');
    outlined(ctx, 'PIKACHU VOLLEYBALL V3', 216, 76, 15, '#ffffff');
    const items = opts.items || ['單人打電腦', '同機雙人', '好友連線', '快速配對', '練習模式', 'AI 對 AI 觀戰', '設定'];
    items.forEach((it, i) => {
      const y = 118 + i * 24;
      const sel = i === (opts.selected || 0);
      if (sel) { rect(ctx, 146, y - 11, 140, 22, 'rgba(20,50,100,.75)'); outlined(ctx, '▶ ' + it, 216, y, 17, '#ffe45e'); }
      else outlined(ctx, it, 216, y, 16, '#ffffff');
    });
    outlined(ctx, '私人遊玩測試版 · 非官方', 216, 292, 11, 'rgba(255,255,255,.9)');
  }

  return { drawScene, drawMenu, drawPlayer, drawBall, DIGITS };
});
