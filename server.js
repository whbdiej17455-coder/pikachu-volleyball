// 皮卡丘打排球 連線版 V2 — 伺服器權威物理（畫面/手感貼近原版）
// 玩法致敬 1997 年 SACHI SOFT《対戦ぴかちゅ〜》與 gorisanson 的線上重製版
// (https://github.com/gorisanson/pikachu-volleyball)，程式碼與繪圖皆為原創重寫，
// 未複製其程式碼或素材。僅供私人娛樂，請勿公開宣傳或收費。
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon' };

const server = http.createServer((req, res) => {
  let urlPath = decodeURIComponent(req.url.split('?')[0]);
  if (urlPath === '/') urlPath = '/index.html';
  const file = path.join(PUBLIC, path.normalize(urlPath));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('找不到頁面'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// ---------- 遊戲常數 ----------
const W = 960, H = 540, GROUND = 472;
const NET_X = W / 2, NET_W = 10, NET_TOP = 322;
const WIN_SCORE = 15;
const TICK = 1000 / 60;

function newPlayer(side) {
  return {
    side, x: side === 0 ? 240 : 720, y: GROUND, vx: 0, vy: 0,
    face: side === 0 ? 1 : -1, onGround: true,
    dive: 0, diveDir: 0, hitCd: 0, hitFlash: 0, connected: false, isAI: false,
    input: { left: false, right: false, jump: false, hit: false, down: false },
    prevHit: false, prevJump: false, aiThink: 0, aiTarget: 0, aiErr: 0,
  };
}

function newGame(mode) {
  return {
    mode, // 'online' | 'single'
    players: [newPlayer(0), newPlayer(1)],
    ball: { x: 240, y: 300, vx: 0, vy: 0, r: 22, spin: 0 },
    score: [0, 0], phase: 'waiting', // waiting|serve|play|point|over
    server: 0, timer: 0, paused: false, lastScorer: -1, rally: 0,
  };
}

function resetPositions(g) {
  g.players[0].x = 240; g.players[1].x = 720;
  for (const p of g.players) { p.y = GROUND; p.vx = 0; p.vy = 0; p.dive = 0; p.onGround = true; }
}
function startServe(g, server) {
  g.server = server; g.phase = 'serve'; g.timer = 60 * 4; g.rally = 0;
  resetPositions(g);
  const s = g.players[server];
  g.ball.x = s.x; g.ball.y = s.y - 130; g.ball.vx = 0; g.ball.vy = 0;
}
function startMatch(g) {
  g.score = [0, 0]; g.paused = false; g.lastScorer = -1;
  startServe(g, Math.random() < 0.5 ? 0 : 1);
}

// ---------- AI ----------
function aiInput(g, p) {
  const b = g.ball, inp = p.input;
  inp.left = inp.right = inp.jump = inp.hit = inp.down = false;
  p.aiThink--;
  // 預測落點
  let t = 0, bx = b.x, by = b.y, bvx = b.vx, bvy = b.vy;
  while (by < GROUND - 40 && t < 240) { bvy += 0.38; bx += bvx; by += bvy; t++; if (bx < b.r || bx > W - b.r) bvx = -bvx; }
  if (p.aiThink <= 0) { p.aiThink = 18; p.aiErr = (Math.random() - 0.5) * 90; }
  const mySide = p.side === 0 ? bx < NET_X : bx > NET_X;
  let target = mySide ? bx + p.aiErr : (p.side === 0 ? 250 : 710);
  target = p.side === 0 ? Math.max(50, Math.min(NET_X - 45, target)) : Math.min(W - 50, Math.max(NET_X + 45, target));
  if (g.phase === 'serve' && g.server === p.side) {
    if (g.timer < 60 * 3) inp.hit = true;
    return;
  }
  if (g.phase !== 'play') return;
  if (p.x < target - 8) inp.right = true;
  else if (p.x > target + 8) inp.left = true;
  const dx = b.x - p.x, dy = (p.y - 45) - b.y;
  if (mySide && Math.abs(dx) < 70 && b.y < p.y - 90 && b.vy > -2 && p.onGround && Math.random() < 0.10) inp.jump = true;
  if (Math.abs(dx) < 62 && Math.abs(dy) < 85) inp.hit = true;
  // 飛撲救遠球
  if (p.onGround && mySide && b.y > GROUND - 90 && Math.abs(dx) > 70 && Math.abs(dx) < 150 && Math.random() < 0.25) {
    inp.hit = true; if (dx > 0) inp.right = true; else inp.left = true;
  }
}

// ---------- 物理 ----------
function stepPlayer(g, p) {
  const inp = p.input;
  if (p.isAI) aiInput(g, p);
  const speed = 5.4;
  if (p.dive > 0) {
    p.dive--;
    p.vx = p.diveDir * (p.dive > 20 ? 9.0 : p.dive > 12 ? 3.0 : 0);
  } else if (p.onGround) {
    p.vx = (inp.right ? speed : 0) - (inp.left ? speed : 0);
  } else {
    const air = (inp.right ? speed : 0) - (inp.left ? speed : 0);
    p.vx += (air - p.vx) * 0.25;
  }
  if (inp.left) p.face = -1;
  if (inp.right) p.face = 1;
  // 跳躍
  if (inp.jump && !p.prevJump && p.onGround && p.dive === 0) {
    p.vy = -13.2; p.onGround = false;
  }
  // 飛撲：地面移動中按擊球
  if (inp.hit && !p.prevHit && p.onGround && p.dive === 0 && (inp.left || inp.right) && g.phase === 'play') {
    const b = g.ball;
    const nearBall = Math.abs(b.x - p.x) < 95 && b.y > p.y - 130;
    if (!nearBall) { p.dive = 38; p.diveDir = inp.right ? 1 : -1; }
  }
  p.prevHit = inp.hit; p.prevJump = inp.jump;
  if (p.hitCd > 0) p.hitCd--;
  if (p.hitFlash > 0) p.hitFlash--;

  p.x += p.vx;
  if (!p.onGround) {
    p.vy += 0.65; p.y += p.vy;
    if (p.y >= GROUND) { p.y = GROUND; p.vy = 0; p.onGround = true; }
  }
  const minX = p.side === 0 ? 36 : NET_X + 42;
  const maxX = p.side === 0 ? NET_X - 42 : W - 36;
  p.x = Math.max(minX, Math.min(maxX, p.x));
}

function stepBall(g) {
  const b = g.ball;
  if (g.phase === 'serve') {
    const s = g.players[g.server];
    b.x = s.x; b.y = s.y - 130 + Math.sin(Date.now() / 220) * 5;
    g.timer--;
    const inp = s.input;
    if ((inp.hit && g.timer < 60 * 4 - 12) || g.timer <= 0) {
      g.phase = 'play';
      b.vx = (g.server === 0 ? 1 : -1) * 5.2;
      b.vy = -10.5;
    }
    return;
  }
  if (g.phase !== 'play') return;

  b.vy += 0.38;
  b.vx *= 0.999;
  b.x += b.vx; b.y += b.vy;
  b.spin += b.vx * 0.02;

  // 牆壁與天花板反彈（原版手感）
  if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx) * 0.92; }
  if (b.x > W - b.r) { b.x = W - b.r; b.vx = -Math.abs(b.vx) * 0.92; }
  if (b.y < b.r) { b.y = b.r; b.vy = Math.abs(b.vy) * 0.9; }

  // 網子碰撞（圓 vs 矩形）
  const nx = Math.max(NET_X - NET_W / 2, Math.min(NET_X + NET_W / 2, b.x));
  const ny = Math.max(NET_TOP, Math.min(GROUND, b.y));
  const ndx = b.x - nx, ndy = b.y - ny;
  const nd2 = ndx * ndx + ndy * ndy;
  if (nd2 < b.r * b.r) {
    if (b.y < NET_TOP && Math.abs(b.x - NET_X) < NET_W / 2 + 6 && b.vy > 0) {
      b.y = NET_TOP - b.r; b.vy = -Math.abs(b.vy) * 0.75; // 網頂彈起
    } else {
      const side = b.x < NET_X ? -1 : 1;
      b.x = NET_X + side * (NET_W / 2 + b.r);
      b.vx = side * Math.max(2.2, Math.abs(b.vx) * 0.72);
    }
  }

  // 角色擊球 / 身體反彈
  for (const p of g.players) {
    if (p.hitCd > 0) continue;
    const cx = p.x, cy = p.y - 42;
    const dx = b.x - cx, dy = b.y - cy;
    const rr = b.r + (p.dive > 0 ? 46 : 38);
    if (dx * dx + dy * dy < rr * rr) {
      const dir = p.side === 0 ? 1 : -1;
      const hitting = p.input.hit;
      if (hitting && !p.onGround) {
        // 跳殺：加速往對方地面
        let aim = dir;
        if (p.input.left) aim = -Math.abs(dir) * (p.side === 0 ? -0.4 : 1);
        if (p.input.right) aim = Math.abs(dir) * (p.side === 0 ? 1 : -0.4);
        if (p.input.down) { b.vx = dir * 5.5; b.vy = 8.5; }        // 下壓短殺
        else if (p.input.jump) { b.vx = aim * 13.5; b.vy = 1.5; } // 上方向強殺（平射）
        else { b.vx = aim * 11.5; b.vy = 6.5; }
      } else if (hitting) {
        // 地面擊球：高吊過網
        b.vx = dir * (4.6 + Math.abs(dx) * 0.045);
        b.vy = -12.6;
      } else {
        // 身體反彈
        b.vx = dx * 0.16 + p.vx * 0.45;
        if (Math.abs(b.vx) < 1.6) b.vx = dir * 1.6;
        b.vy = -10.2;
      }
      b.y = cy - rr + 2;
      p.hitCd = 14; p.hitFlash = 9;
      g.rally++;
    }
  }

  // 落地得分
  if (b.y + b.r >= GROUND + 6) {
    b.y = GROUND + 6 - b.r;
    const scorer = b.x < NET_X ? 1 : 0;
    g.score[scorer]++;
    g.lastScorer = scorer;
    if (g.score[scorer] >= WIN_SCORE) {
      g.phase = 'over'; g.timer = 0;
    } else {
      g.phase = 'point'; g.timer = 80;
    }
  }
}

function stepGame(g) {
  if (g.paused || g.phase === 'waiting' || g.phase === 'over') return;
  for (const p of g.players) stepPlayer(g, p);
  if (g.phase === 'point') {
    g.timer--;
    if (g.timer <= 0) startServe(g, g.lastScorer);
    return;
  }
  stepBall(g);
}

function snapshot(g) {
  return {
    t: 'state',
    phase: g.phase, paused: g.paused, score: g.score, server: g.server,
    winner: g.phase === 'over' ? (g.score[0] > g.score[1] ? 0 : 1) : -1, lastScorer: g.lastScorer, timer: g.timer, rally: g.rally,
    ball: { x: Math.round(g.ball.x * 10) / 10, y: Math.round(g.ball.y * 10) / 10, vx: Math.round(g.ball.vx * 10) / 10, vy: Math.round(g.ball.vy * 10) / 10, spin: Math.round(g.ball.spin * 100) / 100 },
    players: g.players.map(p => ({
      x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10,
      face: p.face, dive: p.dive > 0, diveDir: p.diveDir,
      air: !p.onGround, connected: p.connected, isAI: p.isAI,
      moving: Math.abs(p.vx) > 0.5, vy: Math.round(p.vy * 10) / 10, hitFlash: p.hitFlash, diveT: p.dive,
    })),
  };
}

// ---------- 房間 ----------
const rooms = new Map();
function makeCode() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let code;
  do { code = Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join(''); }
  while (rooms.has(code));
  return code;
}

const wss = new WebSocketServer({ server });
wss.on('connection', (ws) => {
  ws.room = null; ws.slot = -1;
  const send = (obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); };

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    if (msg.t === 'create' || msg.t === 'single') {
      const code = makeCode();
      const mode = msg.t === 'single' ? 'single' : 'online';
      const g = newGame(mode);
      const room = { code, game: g, sockets: [ws, null] };
      rooms.set(code, room);
      ws.room = room; ws.slot = 0;
      g.players[0].connected = true;
      if (mode === 'single') {
        g.players[1].isAI = true; g.players[1].connected = true;
        startMatch(g);
      }
      send({ t: 'joined', code, slot: 0, mode });
    } else if (msg.t === 'join') {
      const code = String(msg.code || '').toUpperCase().trim();
      const room = rooms.get(code);
      if (!room) return send({ t: 'error', message: '找不到這個房間，請確認房號' });
      if (room.game.mode === 'single' || room.sockets[1]) return send({ t: 'error', message: '房間已滿（已有兩名玩家）' });
      room.sockets[1] = ws; ws.room = room; ws.slot = 1;
      room.game.players[1].connected = true;
      send({ t: 'joined', code, slot: 1, mode: 'online' });
      const host = room.sockets[0];
      if (host && host.readyState === 1) host.send(JSON.stringify({ t: 'opponent-joined' }));
      startMatch(room.game);
    } else if (!ws.room) {
      return;
    } else if (msg.t === 'input') {
      const p = ws.room.game.players[ws.slot];
      p.input = {
        left: !!msg.left, right: !!msg.right,
        jump: !!msg.jump, hit: !!msg.hit, down: !!msg.down,
      };
    } else if (msg.t === 'pause') {
      ws.room.game.paused = !ws.room.game.paused;
    } else if (msg.t === 'rematch') {
      const g = ws.room.game;
      if (g.mode === 'single' || (g.players[0].connected && g.players[1].connected)) startMatch(g);
    }
  });

  ws.on('close', () => {
    const room = ws.room;
    if (!room) return;
    room.game.players[ws.slot].connected = false;
    room.sockets[ws.slot] = null;
    const other = room.sockets[1 - ws.slot];
    if (other && other.readyState === 1) other.send(JSON.stringify({ t: 'opponent-left' }));
    if (!room.sockets[0] && !room.sockets[1]) rooms.delete(room.code);
    else if (room.game.phase !== 'over') { room.game.phase = 'waiting'; }
  });
});

// 主迴圈：60Hz 模擬 + 廣播
setInterval(() => {
  for (const room of rooms.values()) {
    stepGame(room.game);
    const snap = JSON.stringify(snapshot(room.game));
    for (const s of room.sockets) if (s && s.readyState === 1) s.send(snap);
  }
}, TICK);

server.listen(PORT, () => console.log(`皮卡丘打排球連線版啟動：http://localhost:${PORT}`));
