// 《東和下樓梯》伺服器：靜態檔案 + 入口密碼（環境變數）+ WebSocket 房間 + 伺服器權威模擬
// 與師哥沙灘排球完全獨立：獨立目錄/服務/環境變數/房間資料。
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const Engine = require('./shared/engine.js');
const CFG = require('./shared/config.js');

const PORT = process.env.PORT || 3000;
// 入口密碼只來自環境變數 SITE_PASSWORD（網站擁有者自行在 Railway Variables 設定）；未設定則鎖站。
const SITE_PASSWORD = process.env.SITE_PASSWORD || '';
const sessions = new Set();
function pwHash(s) { return crypto.createHash('sha256').update(String(s)).digest(); }
function checkPassword(input) {
  if (!SITE_PASSWORD) return false;
  return crypto.timingSafeEqual(pwHash(input || ''), pwHash(SITE_PASSWORD));
}
function authed(req) {
  const cookie = req.headers.cookie || '';
  const m = cookie.match(/dh_session=([a-f0-9]+)/);
  return m && sessions.has(m[1]);
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
const PUBLIC = path.join(__dirname, 'public');
const SHARED = path.join(__dirname, 'shared');

function loginPage(msg) {
  return `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>東和下樓梯</title><style>body{font-family:system-ui;background:#0f172a;color:#e2e8f0;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0}
.card{background:#1e293b;padding:32px;border-radius:16px;max-width:340px;width:90%}input,button{width:100%;padding:12px;margin-top:12px;border-radius:8px;border:0;font-size:16px;box-sizing:border-box}
button{background:#f59e0b;color:#111;font-weight:700;cursor:pointer}.note{color:#94a3b8;font-size:13px;line-height:1.6}</style></head>
<body><div class="card"><h1>🏢 東和下樓梯</h1><p class="note">私人非商業遊玩。美術與程式為 clean-room 自行重繪重實作，非原版素材。</p>
${SITE_PASSWORD ? '' : '<p style="color:#ffb3b3">尚未設定 SITE_PASSWORD：請網站擁有者到 Railway 專案 → Variables 新增 SITE_PASSWORD（自訂密碼）後重新部署。</p>'}
${msg ? `<p style="color:#fca5a5">${msg}</p>` : ''}
<form method="POST" action="/login"><input type="password" name="password" placeholder="入口密碼" autocomplete="current-password"><button type="submit">進入</button></form>
</div></body></html>`;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
  if (url.pathname === '/login' && req.method === 'POST') {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      const pw = new URLSearchParams(body).get('password');
      if (checkPassword(pw)) {
        const token = crypto.randomBytes(24).toString('hex');
        sessions.add(token);
        res.writeHead(302, { 'Set-Cookie': `dh_session=${token}; HttpOnly; Path=/; Max-Age=${30 * 86400}; SameSite=Lax`, Location: '/' });
        res.end();
      } else {
        res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(loginPage('密碼錯誤'));
      }
    });
    return;
  }
  if (!authed(req)) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(loginPage(''));
  }
  let filePath;
  if (url.pathname === '/') filePath = path.join(PUBLIC, 'index.html');
  else if (url.pathname.startsWith('/shared/')) filePath = path.join(SHARED, path.basename(url.pathname));
  else {
    // 允許 public 子目錄（如 assets/chars/shige/idle.png），但禁止跳出 PUBLIC
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    filePath = path.normalize(path.join(PUBLIC, rel));
    if (!filePath.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end('forbidden'); }
  }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// ---------- 房間與伺服器權威模擬 ----------
const rooms = new Map(); // code -> room
function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do { code = Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join(''); } while (rooms.has(code));
  return code;
}
function roomState(room) {
  return {
    code: room.code, hostId: room.hostId, started: room.started,
    players: room.players.map(p => ({ id: p.id, name: p.name, char: p.char, ready: p.ready, connected: !!p.ws, isHost: p.id === room.hostId })),
    settings: room.settings, hasPassword: !!room.passwordHash,
  };
}
function broadcast(room, msg) {
  const s = JSON.stringify(msg);
  for (const p of room.players) if (p.ws && p.ws.readyState === 1) p.ws.send(s);
}
function startGame(room) {
  const seed = room.settings.seed != null ? room.settings.seed >>> 0 : (Math.random() * 0xffffffff) >>> 0;
  room.game = Engine.createGame({
    seed,
    players: room.players.map(p => ({ name: p.name, char: p.char })),
    maxFloor: room.settings.mode === 'hundred' ? 100 : 0,
    hp: room.settings.hp || 0, difficulty: room.settings.difficulty, disabledTypes: room.settings.disabledTypes,
  });
  room.started = true;
  room.inputs = room.players.map(() => ({ left: false, right: false }));
  console.log(`[東和下樓梯] 開局 room=${room.code} seed=${room.game.seed} players=${room.players.length} mode=${room.settings.mode} difficulty=${room.game.difficulty} version=${room.game.version} at=${new Date().toISOString()}`);
  broadcast(room, { type: 'started', room: roomState(room), seed: room.game.seed });
  if (room.timer) clearInterval(room.timer);
  let snapCounter = 0;
  room.timer = setInterval(() => {
    Engine.step(room.game, room.inputs);
    snapCounter++;
    if (snapCounter % 2 === 0 || room.game.over) { // 60Hz 模擬、30Hz 快照（配合客戶端插值/預測）
      broadcast(room, { type: 'snapshot', snap: Engine.snapshot(room.game) });
    }
    if (room.game.over) {
      clearInterval(room.timer); room.timer = null; room.started = false;
      room.players.forEach(p => p.ready = false);
      broadcast(room, { type: 'result', ranking: Engine.ranking(room.game), room: roomState(room) });
    }
  }, 1000 / 60);
}

const wss = new WebSocketServer({
  server,
  verifyClient: (info, cb) => cb(authed(info.req)),
});
wss.on('connection', (ws) => {
  let me = null, room = null;
  const send = (m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
  ws.on('message', (raw) => {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    if (msg.type === 'create') {
      // 房間密碼：選填簡單 4 位數字（與入口 SITE_PASSWORD、6 位房碼不同）；只存雜湊
      const rp = msg.roomPassword == null ? '' : String(msg.roomPassword);
      if (rp !== '' && !/^\d{4}$/.test(rp)) return send({ type: 'error', message: '房間密碼須為 4 位數字（或留空不設）' });
      const code = makeCode();
      room = { code, hostId: null, players: [], started: false, game: null, timer: null, inputs: [], passwordHash: rp ? pwHash(rp) : null, settings: { mode: msg.mode || 'survival', hp: 12, difficulty: CFG.sanitizeDifficulty(msg.difficulty), disabledTypes: Array.isArray(msg.disabledTypes)?msg.disabledTypes.filter(t=>['convL','convR','spring','flip'].includes(t)):[] } };
      rooms.set(code, room);
      me = { id: crypto.randomBytes(6).toString('hex'), name: String(msg.name || '玩家').slice(0, 12), char: CFG.sanitizeStyle(msg.char), ready: false, ws, token: crypto.randomBytes(12).toString('hex') };
      room.hostId = me.id; room.players.push(me);
      send({ type: 'joined', you: me.id, token: me.token, room: roomState(room) });
      return;
    }
    if (msg.type === 'join') {
      const r = rooms.get(String(msg.code || '').toUpperCase());
      if (!r) return send({ type: 'error', message: '房間不存在' });
      // 重連：token 相符且在期限內
      const existing = msg.token && r.players.find(p => p.token === msg.token);
      if (existing) {
        room = r; me = existing; me.ws = ws; me.disconnectedAt = 0;
        send({ type: 'joined', you: me.id, token: me.token, room: roomState(room), reconnected: true });
        broadcast(room, { type: 'room', room: roomState(room) });
        return;
      }
      if (r.passwordHash) {
        const rp = msg.roomPassword == null ? '' : String(msg.roomPassword);
        if (!/^\d{4}$/.test(rp)) return send({ type: 'error', message: '此房間需要 4 位數字密碼' });
        if (!crypto.timingSafeEqual(pwHash(rp), r.passwordHash)) return send({ type: 'error', message: '房間密碼錯誤' });
      }
      if (r.players.length >= 10) return send({ type: 'error', message: '房間已滿（最多10人）' });
      if (r.started) return send({ type: 'error', message: '對局進行中，請等下一場' });
      room = r;
      me = { id: crypto.randomBytes(6).toString('hex'), name: String(msg.name || '玩家').slice(0, 12), char: CFG.sanitizeStyle(msg.char), ready: false, ws, token: crypto.randomBytes(12).toString('hex') };
      room.players.push(me);
      send({ type: 'joined', you: me.id, token: me.token, room: roomState(room) });
      broadcast(room, { type: 'room', room: roomState(room) });
      return;
    }
    if (!room || !me) return;
    if (msg.type === 'ready') { me.ready = !!msg.ready; broadcast(room, { type: 'room', room: roomState(room) }); }
    else if (msg.type === 'char') { // 選人物：非法造型擋下、比賽中不可改；合法則同步全房
      if (!room.started && CFG.isStyle(msg.char)) { me.char = msg.char; broadcast(room, { type: 'room', room: roomState(room) }); }
    }
    else if (msg.type === 'settings' && me.id === room.hostId && !room.started) {
      if (msg.mode) room.settings.mode = msg.mode;
      if (msg.difficulty) room.settings.difficulty = CFG.sanitizeDifficulty(msg.difficulty);
      if (Array.isArray(msg.disabledTypes)) room.settings.disabledTypes = msg.disabledTypes.filter(t=>['convL','convR','spring','flip'].includes(t));
      // 管理員/測試模式：房主可指定 Seed 重現地圖（僅房主、開局前；站台已密碼保護）
      if (msg.seed != null) room.settings.seed = isFinite(+msg.seed) ? (+msg.seed) >>> 0 : null;
      broadcast(room, { type: 'room', room: roomState(room) });
    }
    else if (msg.type === 'start' && me.id === room.hostId && !room.started) {
      if (room.players.length < 1) return;
      startGame(room);
    }
    else if (msg.type === 'input' && room.started) {
      const i = room.players.indexOf(me);
      if (i >= 0) room.inputs[i] = { left: !!msg.left, right: !!msg.right, seq: msg.seq | 0 };
    }
    else if (msg.type === 'ping') send({ type: 'pong', t: msg.t });
    else if (msg.type === 'leave') { ws.close(); }
  });
  ws.on('close', () => {
    if (!room || !me) return;
    me.ws = null; me.disconnectedAt = Date.now();
    const r = room, m = me;
    broadcast(r, { type: 'room', room: roomState(r) });
    // 10 秒重連寬限；逾時移除（對局中角色由引擎照常物理/傷害，不無敵）
    setTimeout(() => {
      if (m.ws) return;
      const i = r.players.indexOf(m);
      if (i >= 0 && !r.started) {
        r.players.splice(i, 1);
        if (r.hostId === m.id && r.players.length) r.hostId = r.players[0].id; // 房主移交
        if (!r.players.length) { if (r.timer) clearInterval(r.timer); rooms.delete(r.code); }
        else broadcast(r, { type: 'room', room: roomState(r) });
      }
    }, 10000);
  });
});

server.listen(PORT, () => console.log(`東和下樓梯 listening on ${PORT}`));
module.exports = { server, rooms };
