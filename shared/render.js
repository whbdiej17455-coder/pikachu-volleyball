'use strict';
/* Program-drawn pixel art (clean-room): no sprites/assets copied.
   drawScene(ctx, snap, opts) — ctx is a Canvas2D-like context, 432x304 logic. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PikaRender = factory();
}) (typeof self !== 'undefined' ? self : this, function () {
  const Sprite = (typeof module === 'object' && module.exports)
    ? require('./sprite')
    : (typeof self !== 'undefined' ? self.PikaSprite : null);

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
  function ell(ctx, x, y, rx, ry, c) {
    ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, 7); ctx.fill();
  }
  function poly(ctx, pts, c) {
    ctx.fillStyle = c; ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath(); ctx.fill();
  }
  function digit(ctx, d, x, y, s, c, shadow) {
    const g = DIGITS[d]; if (!g) return;
    for (let r = 0; r < 7; r++) for (let col = 0; col < 5; col++) if (g[r][col] === '1') {
      if (shadow) rect(ctx, x + col * s + 2, y + r * s + 2, s, s, shadow);
      rect(ctx, x + col * s, y + r * s, s, s, c);
    }
  }
  function score(ctx, n, x, y) {
    const s = 6; // digit 30x42, original-style big white numerals, no plate
    if (n >= 10) { digit(ctx, String(Math.floor(n / 10)), x, y, s, '#fff', '#1c5d99'); digit(ctx, String(n % 10), x + 36, y, s, '#fff', '#1c5d99'); }
    else digit(ctx, String(n), x + 18, y, s, '#fff', '#1c5d99');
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
  function drawBackground(ctx, t, clouds, W) { W = W || 432; const sx = W / 432;
    const bands = ['#59b7ec','#68c0f0','#78c9f3','#8ad2f6','#9cdaf8','#aee2fa'];
    bands.forEach((c, i) => rect(ctx, 0, i * 32, W, 32, c));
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
    ctx.beginPath(); ctx.moveTo(250*sx, 198); ctx.lineTo(330*sx, 150); ctx.lineTo(W, 198); ctx.closePath(); ctx.fill();
    // sea
    rect(ctx, 0, 192, W, 56, '#1e7fc4');
    rect(ctx, 0, 192, W, 6, '#3fa8dd');
    for (let i = 0; i < Math.ceil(W/16); i++) {
      const wx = i * 16 + ((t * 1 + i * 7) % 8);
      const wy = 202 + ((i * 13 + Math.floor(t / 6)) % 34);
      rect(ctx, wx, wy, 9, 2, 'rgba(255,255,255,.75)');
    }
    // beach: red clay line, white line, yellow sand (original layout rows)
    rect(ctx, 0, 248, W, 16, '#c95f3d');
    rect(ctx, 0, 248, W, 3, '#e07a52');
    rect(ctx, 0, 264, W, 8, '#f4f0e6');
    rect(ctx, 0, 272, W, 32, '#f2d06b');
    rect(ctx, 0, 272, W, 4, '#f8e08a');
    for (let i = 0; i < 80; i++) rect(ctx, (i * 73) % W, 278 + (i * 29) % 24, 3, 2, 'rgba(190,150,60,.55)');
    // court side lines
    rect(ctx, 24, 248, 4, 40, 'rgba(255,255,255,.85)');
    rect(ctx, W - 28, 248, 4, 40, 'rgba(255,255,255,.85)');
  }

  function drawNet(ctx, W) {
    const cx = (W || 432) / 2;
    ctx.strokeStyle = 'rgba(240,248,255,.8)'; ctx.lineWidth = 1;
    for (let x = cx - 8; x <= cx + 8; x += 4) { ctx.beginPath(); ctx.moveTo(x + .5, 184); ctx.lineTo(x + .5, 272); ctx.stroke(); }
    for (let y = 188; y <= 272; y += 6) { ctx.beginPath(); ctx.moveTo(cx - 8, y + .5); ctx.lineTo(cx + 8, y + .5); ctx.stroke(); }
    rect(ctx, cx - 10, 184, 2, 92, '#7a4a2b'); rect(ctx, cx + 8, 184, 2, 92, '#7a4a2b');
    rect(ctx, cx - 12, 176, 24, 9, '#e23b3b');
    rect(ctx, cx - 12, 176, 24, 3, '#ff7a6b');
    rect(ctx, cx - 4, 185, 8, 91, 'rgba(122,74,43,.35)');
  }

  function shadow(ctx, x, yGround, w) {
    ctx.fillStyle = 'rgba(90,60,20,.35)';
    ctx.beginPath(); ctx.ellipse(x, 273, w, 5, 0, 0, 7); ctx.fill();
  }

  // Round chubby character drawn with ellipses/polygons in a 64x64 box
  // centred at (cx,cy), proportions matched to the classic look by eye:
  // one merged head+body blob, long diagonal ears with black tips, big red
  // cheek, lightning tail. facing: 1 right / -1 left. pose from state 0..6.
  function drawPlayer(ctx, p, opts) {
    opts = opts || {};
    if (Sprite) {
      Sprite.draw(ctx, p, opts.side);
      const cx0 = Math.round(p.x), cy0 = Math.round(p.y);
      if (opts.marker) {
        ctx.fillStyle = '#e8382a';
        ctx.beginPath(); ctx.moveTo(cx0 - 7, cy0 - 56); ctx.lineTo(cx0 + 7, cy0 - 56);
        ctx.lineTo(cx0, cy0 - 46); ctx.closePath(); ctx.fill();
      }
      if (opts.name) outlined(ctx, opts.name, cx0, cy0 - 62, 11, '#ffffff');
      return;
    }
    const cx = Math.round(p.x), cy = Math.round(p.y);
    const f = (p.state === 3 || p.state === 4) ? (p.divingDir || p.facing || 1) : (p.facing || 1);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(f, 1);
    if (p.state === 3) ctx.rotate(0.45);
    if (p.state === 4) { ctx.rotate(1.2); ctx.translate(0, 8); }
    const Y = '#ffdc3d', YD = '#f2b705', BK = '#2b2620', RD = '#e8382a', WH = '#fff', BR = '#9c6224';
    const fr = p.frame || 0;
    const bob = p.state === 0 ? [0,-1,-2,-1,0][fr] : 0;
    const legSwing = p.state === 0 ? [0,4,0,-4,0][fr] : 0;
    const armSwing = p.state === 0 ? [0,-3,0,3,0][fr] : 0;
    // lightning tail behind (left), brown base
    const tw = p.state === 5 ? Math.sin(fr * 1.6) * 3 : 0;
    poly(ctx, [[-14,10+tw],[-30,12+tw],[-24,2+tw],[-34,0+tw],[-26,-14+tw],[-12,-8+tw],[-18,0+tw],[-10,2+tw]], Y);
    poly(ctx, [[-16,12+tw],[-24,12+tw],[-19,4+tw],[-12,5+tw]], BR);
    // ears: long, diagonal, black tips (behind head)
    const droop = p.state === 6 ? 10 : 0;
    poly(ctx, [[-8,-16+bob],[-30,-38+bob+droop],[-22,-42+bob+droop],[-2,-22+bob]], Y);
    poly(ctx, [[-22,-33+bob+droop],[-30,-38+bob+droop],[-22,-42+bob+droop],[-15,-34+bob+droop]], BK);
    poly(ctx, [[8,-20+bob],[24,-42+bob+droop],[30,-36+bob+droop],[16,-16+bob]], Y);
    poly(ctx, [[19,-35+bob+droop],[24,-42+bob+droop],[30,-36+bob+droop],[24,-29+bob+droop]], BK);
    // feet: flat ovals
    if (p.state === 1 || p.state === 2) {
      ell(ctx, -10, 28, 10, 5, YD); ell(ctx, 12, 29, 10, 5, YD);
    } else if (p.state === 5) {
      ell(ctx, -11, 29, 10, 5, YD); ell(ctx, 11, 29, 10, 5, YD);
    } else {
      ell(ctx, -11 + legSwing, 29, 11, 5, YD); ell(ctx, 11 - legSwing, 29, 11, 5, YD);
    }
    // merged head+body blob with thin outline
    ell(ctx, 0, 2 + bob, 25, 27, BK);
    ell(ctx, 0, 2 + bob, 23.5, 25.5, Y);
    ell(ctx, 3, 12 + bob, 15, 15, '#ffe873');
    // back stripes peeking on the left edge
    poly(ctx, [[-23,-2+bob],[-15,0+bob],[-15,5+bob],[-22,4+bob]], BR);
    poly(ctx, [[-22,8+bob],[-15,9+bob],[-15,14+bob],[-21,13+bob]], BR);
    // arms by pose (small tapered)
    if (p.state === 2) {           // spike: front arm up-forward
      poly(ctx, [[12,-8],[26,-30],[32,-24],[18,0]], Y);
      ell(ctx, 29, -27, 6, 6, YD);
      poly(ctx, [[-16,2],[-26,14],[-20,18],[-11,8]], Y);
    } else if (p.state === 1) {    // jump: arms up
      poly(ctx, [[14,-6],[24,-24],[29,-19],[19,2]], Y);
      poly(ctx, [[-14,-6],[-24,-22],[-19,-26],[-9,0]], Y);
    } else if (p.state === 3) {    // dive: arms forward
      poly(ctx, [[14,0],[34,-4],[34,4],[15,8]], Y);
      ell(ctx, 34, 0, 6, 6, YD);
    } else if (p.state === 5) {    // win: both up, bounce
      const b2 = [0,-4,-6,-4,0][fr];
      poly(ctx, [[13,-6+b2],[24,-26+b2],[29,-21+b2],[18,2+b2]], Y);
      poly(ctx, [[-13,-6+b2],[-24,-26+b2],[-19,-30+b2],[-8,0+b2]], Y);
    } else if (p.state === 6) {    // lose: droop
      poly(ctx, [[14,6],[24,20],[18,24],[10,12]], YD);
      poly(ctx, [[-14,6],[-24,20],[-18,24],[-10,12]], YD);
    } else {
      poly(ctx, [[15,4+armSwing],[25,16+armSwing],[19,20+armSwing],[11,10+armSwing]], Y);
      poly(ctx, [[-15,4-armSwing],[-25,16-armSwing],[-19,20-armSwing],[-11,10-armSwing]], Y);
    }
    // cheek (big red circle, front side)
    ell(ctx, 16, -2 + bob, 7, 7, RD);
    ell(ctx, 13.5, -4.5 + bob, 2.2, 2.2, '#ff9a8a');
    // eye / nose / mouth
    if (p.state === 6) {
      rect(ctx, 4, -15 + bob, 8, 2, BK); rect(ctx, 7, -13 + bob, 2, 5, BK);
      rect(ctx, 9, 4 + bob, 8, 2, BK);
    } else if (p.state === 4) {
      rect(ctx, 3, -16 + bob, 9, 3, BK);
      ell(ctx, 11, 2 + bob, 4, 3, '#8a3b2b');
    } else if (p.state === 5) {
      rect(ctx, 3, -16 + bob, 9, 3, BK);
      ell(ctx, 10, 2 + bob, 5, 4, '#8a3b2b');
      ell(ctx, 10, 4 + bob, 3, 2, '#e87a8a');
    } else {
      ell(ctx, 8, -14 + bob, 4, 5, BK);
      ell(ctx, 9.5, -16 + bob, 1.8, 2.2, WH);
      rect(ctx, 16, -9 + bob, 3, 2, BK);
      if (p.state === 2 || p.state === 3) ell(ctx, 11, 3 + bob, 4, 3, '#8a3b2b');
      else { rect(ctx, 7, 3 + bob, 5, 2, BK); rect(ctx, 11, 4 + bob, 4, 2, BK); }
    }
    ctx.restore();
    if (opts.marker) {
      ctx.fillStyle = '#e8382a';
      ctx.beginPath(); ctx.moveTo(cx - 7, cy - 56); ctx.lineTo(cx + 7, cy - 56); ctx.lineTo(cx, cy - 46); ctx.closePath(); ctx.fill();
    }
    if (opts.name) outlined(ctx, opts.name, cx, cy - 62, 11, '#ffffff');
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

  function drawFactoryBackground(ctx, img, W) { W = W || 432;
    if (img && img.complete !== false && (img.naturalWidth || img.width)) {
      ctx.drawImage(img, 0, 0, W, 304);
      rect(ctx, 0, 0, W, 304, 'rgba(20,30,45,.18)');
    } else {
      rect(ctx, 0, 0, W, 304, '#8fa3b0');
    }
    // court floor aligned with feet baseline (ground y=272)
    rect(ctx, 0, 248, W, 56, 'rgba(70,72,70,.55)');
    rect(ctx, 0, 248, W, 3, 'rgba(255,255,255,.85)');
    rect(ctx, 0, 264, W, 4, 'rgba(244,240,230,.75)');
    rect(ctx, 24, 248, 4, 40, 'rgba(255,255,255,.85)');
    rect(ctx, W - 28, 248, 4, 40, 'rgba(255,255,255,.85)');
  }

  function drawVideoCourt(ctx, W) { W = W || 432;
    // V3.8: YouTube video plays in an iframe BEHIND the canvas; canvas stays
    // transparent except a dim layer + court lines so ball/players stay clear.
    if (ctx.clearRect) ctx.clearRect(0, 0, W, 304);
    rect(ctx, 0, 0, W, 304, 'rgba(10,18,30,.34)');
    rect(ctx, 0, 248, W, 56, 'rgba(20,24,28,.42)');
    rect(ctx, 0, 248, W, 3, 'rgba(255,255,255,.9)');
    rect(ctx, 0, 264, W, 4, 'rgba(244,240,230,.8)');
    rect(ctx, 24, 248, 4, 40, 'rgba(255,255,255,.9)');
    rect(ctx, W - 28, 248, 4, 40, 'rgba(255,255,255,.9)');
  }

  function drawScene(ctx, snap, opts) {
    opts = opts || {};
    const t = opts.tick || 0;
    const W = snap.courtW || opts.courtW || 432, cx = W / 2;
    if (opts.background === 'youtube') drawVideoCourt(ctx, W);
    else if (opts.background === 'factory') drawFactoryBackground(ctx, opts.bgImage, W);
    else drawBackground(ctx, t, opts.clouds, W);
    // shadows (fixed y=273, follow x)
    snap.players.forEach(p => { if (p.active !== false) shadow(ctx, p.x, 273, 26); });
    shadow(ctx, snap.ball.x, 273, 16);
    snap.players.forEach((p, i) => { if (p.active === false) return; drawPlayer(ctx, p, {
      marker: opts.markerSide === i, side: i,
      name: opts.names ? opts.names[i] : null,
    }); });
    // power-hit afterimages: hyper at prev, trail at prev2
    if (snap.ball.isPowerHit) {
      drawBall(ctx, { x: snap.ball.prev2X, y: snap.ball.prev2Y, rotation: snap.ball.rotation }, 0.25);
      drawBall(ctx, { x: snap.ball.prevX, y: snap.ball.prevY, rotation: snap.ball.rotation }, 0.5);
    }
    drawBall(ctx, snap.ball);
    drawNet(ctx, W);
    // punch ring
    if (snap.ball.punch && snap.ball.punch.r > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(snap.ball.punch.x, snap.ball.punch.y, 22 - snap.ball.punch.r / 2, 0, 7); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,210,60,.9)';
      ctx.beginPath(); ctx.arc(snap.ball.punch.x, snap.ball.punch.y, 14 - snap.ball.punch.r / 3, 0, 7); ctx.stroke();
    }
    // score numerals top corners (original: plain white digits on sky)
    score(ctx, snap.scores[0], 10, 8);
    score(ctx, snap.scores[1], W - 76, 8);
    // serve indicator
    const sx = snap.server === 0 ? 44 : W - 44;
    ctx.fillStyle = '#ffe45e';
    ctx.beginPath(); ctx.moveTo(sx - 6, 52); ctx.lineTo(sx + 6, 52); ctx.lineTo(sx, 60); ctx.closePath(); ctx.fill();

    if (snap.phase === 'ready' && Math.floor(snap.phaseFrame / 5) % 2 === 0) {
      outlined(ctx, 'READY', cx, 50, 26, '#ffe45e');
    }
    if (snap.phase === 'point' || snap.phase === 'fade') {
      outlined(ctx, '得分！', cx, 66, 30, '#ffffff');
    }
    if (snap.phase === 'gameEnd' || snap.phase === 'ended') {
      const w = snap.players.length === 4 ? (snap.winner === 0 ? '左隊' : '右隊')
        : (opts.names && opts.names[snap.winner] ? opts.names[snap.winner] : (snap.winner === 0 ? '1P' : '2P'));
      outlined(ctx, w + ' 獲勝！', cx, 60, 34, '#ffe45e');
      outlined(ctx, snap.scores[0] + ' - ' + snap.scores[1], cx, 96, 22, '#ffffff');
    }
    if (opts.banner) outlined(ctx, opts.banner, cx, opts.bannerY || 120, opts.bannerSize || 24, '#ffffff');
    if (opts.fadeAlpha) rect(ctx, 0, 0, W, 304, 'rgba(0,0,0,' + opts.fadeAlpha + ')');
  }

  function drawMenu(ctx, opts) {
    opts = opts || {};
    const snap = opts.snap || {
      players: [{ x: 108, y: 244, state: 0, frame: (opts.tick || 0) % 5, facing: 1 },
                { x: 324, y: 244, state: 0, frame: ((opts.tick || 0) + 2) % 5, facing: -1 }],
      ball: { x: 216, y: 120 + Math.sin((opts.tick || 0) / 8) * 14, rotation: 0, isPowerHit: false, punch: null },
      scores: [0, 0], server: 0, phase: 'menu', phaseFrame: 0, winner: -1,
    };
    drawScene(ctx, snap, { tick: opts.tick, clouds: opts.clouds, background: opts.background, bgImage: opts.bgImage });
    outlined(ctx, '師哥沙灘排球', 216, 44, 40, '#ffe45e');
    outlined(ctx, 'VOLLEYBALL V3.9 · 私人遊玩', 216, 76, 15, '#ffffff');
    const items = opts.items || ['單人打電腦', '同機雙人', '好友連線', '快速配對', '4人 PK', '練習模式', 'AI 對 AI 觀戰', '設定'];
    items.forEach((it, i) => {
      const y = 104 + i * 22;
      const sel = i === (opts.selected || 0);
      if (sel) { rect(ctx, 146, y - 11, 140, 22, 'rgba(20,50,100,.75)'); outlined(ctx, '▶ ' + it, 216, y, 17, '#ffe45e'); }
      else outlined(ctx, it, 216, y, 16, '#ffffff');
    });
    outlined(ctx, '私人遊玩測試版 · 非官方', 216, 292, 11, 'rgba(255,255,255,.9)');
  }

  return { drawScene, drawMenu, drawPlayer, drawBall, DIGITS };
});
