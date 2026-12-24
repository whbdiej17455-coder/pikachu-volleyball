'use strict';
/* Pikachu Volleyball V3 test server (clean-room).
   Sync model: server-authoritative fixed-timestep simulation using the SAME
   shared/engine.js as the browser; clients send inputs, receive snapshots
   (25/30 Hz) and interpolate. Chosen over lockstep for Taiwan friend play:
   one authority = no desync, reconnect = resend snapshot, latency hidden by
   interpolation; cost is input delay ~1 RTT (acceptable on TW broadband). */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { Game } = require('./shared/engine');
const Net = require('./shared/netcode');

const PORT = process.env.PORT || 3000;
const RECONNECT_MS = +(process.env.RECONNECT_MS || 60000);
const ROOM_IDLE_MS = +(process.env.ROOM_IDLE_MS || 10 * 60 * 1000);
const QUEUE_TIMEOUT_MS = +(process.env.QUEUE_TIMEOUT_MS || 60000);
const READY_TIMEOUT_MS = +(process.env.READY_TIMEOUT_MS || 60000);
const ROOT = __dirname;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
               '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.md': 'text/plain; charset=utf-8',
               '.webmanifest': 'application/manifest+json; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp',
               '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };

/* ---- Site password gate (V3.1) ----
   Password comes ONLY from the SITE_PASSWORD environment variable (set by
   the owner in Railway Variables; never hard-coded, never in the zip).
   If SITE_PASSWORD is unset the site stays locked and shows setup
   instructions instead of serving the game. Sessions are random tokens
   held in memory; a server restart simply asks friends to log in again. */
const SITE_PASSWORD = process.env.SITE_PASSWORD || '';
const sessions = new Set();
function parseCookies(req) {
  const out = {};
  String(req.headers.cookie || '').split(';').forEach(part => {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}
function isAuthed(req) {
  const t = parseCookies(req).pika_auth;
  return !!t && sessions.has(t);
}
function passwordMatches(given) {
  if (!SITE_PASSWORD) return false;
  const a = crypto.createHash('sha256').update(String(given || '')).digest();
  const b = crypto.createHash('sha256').update(SITE_PASSWORD).digest();
  return crypto.timingSafeEqual(a, b);
}
const NOTICE_HTML = '<section style="max-width:560px;margin:18px auto;text-align:left;font-size:13px;line-height:1.8;opacity:.92">'
  + '<h2 style="font-size:15px">個人非商業用途開發聲明</h2>'
  + '<p>本專案僅供本人私人娛樂、程式研究及技術測試使用，並非商業營運專案。僅供本人私人使用；'
  + '不對外公開提供遊戲服務；不收取任何費用；不加入廣告或營利機制；不公開散布修改後的原始碼及遊戲素材；'
  + '不主張原始遊戲、角色及素材的著作權；保留原作者署名及著作權聲明；透過密碼限制網站存取。</p>'
  + '<p>原作 © SACHI SOFT / SAWAYAKAN Programmers、© Satoshi Takenouchi (1997)；'
  + '網頁版研究致敬：gorisanson（github.com/gorisanson/pikachu-volleyball、'
  + 'github.com/gorisanson/pikachu-volleyball-p2p-online）。'
  + '本聲明僅說明私人非商業使用目的，不代表已取得原作者或第三方權利人的正式授權。'
  + '本版程式、像素素材與音效皆自行重寫／繪製／合成，未複製原作或第三方 repo 之程式與素材。</p></section>';
function loginPage(error) {
  const setup = SITE_PASSWORD ? '' :
    '<p style="color:#ffb3b3">尚未設定 SITE_PASSWORD：請網站擁有者到 Railway 專案 → Variables 新增 SITE_PASSWORD（自訂密碼）後重新部署。</p>';
  return '<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<meta name="description" content="師哥沙灘排球 連線版：開房間、房碼連線、4人 PK，私人遊玩。">'
    + '<meta property="og:type" content="website">'
    + '<meta property="og:site_name" content="師哥沙灘排球">'
    + '<meta property="og:title" content="師哥沙灘排球 連線版">'
    + '<meta property="og:description" content="開房間、房碼連線、4人 PK，點連結來玩，私人遊玩。">'
    + '<meta property="og:image" content="/public/assets/og-cover.jpg">'
    + '<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">'
    + '<meta name="twitter:card" content="summary_large_image">'
    + '<meta name="twitter:title" content="師哥沙灘排球 連線版">'
    + '<meta name="twitter:description" content="開房間、房碼連線、4人 PK，點連結來玩，私人遊玩。">'
    + '<meta name="twitter:image" content="/public/assets/og-cover.jpg">'
    + '<title>師哥沙灘排球（私人遊玩）</title></head>'
    + '<body style="margin:0;background:#123a5e;color:#fff;font-family:system-ui,sans-serif;text-align:center;padding:24px 14px">'
    + '<h1 style="font-size:22px">🏐 師哥沙灘排球</h1>'
    + '<p>私人遊玩，請輸入密碼</p>' + setup
    + (error ? '<p style="color:#ffb3b3">密碼不正確，請再試一次</p>' : '')
    + '<form method="POST" action="/login">'
    + '<input type="password" name="password" autocomplete="current-password" autofocus '
    + 'style="padding:12px;font-size:16px;border-radius:8px;border:0;width:min(280px,80vw)">'
    + '<br><br><button type="submit" style="background:#ffd83d;color:#333;border:0;border-radius:8px;'
    + 'padding:12px 28px;font-size:16px;font-weight:700;cursor:pointer">進入遊戲</button></form>'
    + NOTICE_HTML + '</body></html>';
}

const server = http.createServer((req, res) => {
  let url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/health') { res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, rooms: rooms.size, queue: queue.length })); }
  if (url === '/login' && req.method === 'GET') {
    if (isAuthed(req)) { res.writeHead(302, { Location: '/' }); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(loginPage(false));
  }
  if (url === '/login' && req.method === 'POST') {
    let body = '';
    req.on('data', c => { body += c; if (body.length > 4096) req.destroy(); });
    req.on('end', () => {
      const given = new URLSearchParams(body).get('password') || '';
      if (!passwordMatches(given)) {
        res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(loginPage(true));
      }
      const token = crypto.randomBytes(24).toString('hex');
      sessions.add(token);
      const secure = String(req.headers['x-forwarded-proto'] || '').includes('https') ? '; Secure' : '';
      res.writeHead(302, { Location: '/',
        'Set-Cookie': 'pika_auth=' + token + '; HttpOnly; Path=/; SameSite=Lax; Max-Age=2592000' + secure });
      res.end();
    });
    return;
  }
  if (url === '/logout') {
    sessions.delete(parseCookies(req).pika_auth);
    res.writeHead(302, { Location: '/login',
      'Set-Cookie': 'pika_auth=; HttpOnly; Path=/; Max-Age=0' });
    return res.end();
  }
  if (url === '/public/assets/og-cover.jpg') { // share-preview cover: crawlers have no session
    return fs.readFile(path.join(ROOT, 'public/assets/og-cover.jpg'), (err, data) => {
      if (err) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400' });
      res.end(data);
    });
  }
  if (!isAuthed(req)) { res.writeHead(302, { Location: '/login' }); return res.end(); }
  if (url === '/') url = '/public/index.html';
  const file = path.normalize(path.join(ROOT, url));
  if (!file.startsWith(ROOT) || file.includes('node_modules') || file.includes('/test/')) {
    res.writeHead(403); return res.end('forbidden');
  }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
                         'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

const rooms = new Map();   // numeric code -> room (V3.9: digits only)
const queue = [];          // quick-match waiting sockets
function newCode() {
  let c;
  do { c = String(crypto.randomInt(1000, 10000)); } while (rooms.has(c));
  return c;
}
const validRoomCode = c => /^\d{3,8}$/.test(String(c || '').trim());
const slotSide = (room, i) => room.settings.playerCount === 4 ? (i < 2 ? 0 : 1) : i;
const send = (ws, obj) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); };

function makeRoom(settings, code) {
  const st = sanitizeSettings(settings);
  const room = {
    code: code && validRoomCode(code) ? String(code).trim() : newCode(),
    createdAt: Date.now(), lastActivity: Date.now(),
    settings: st, password: '',
    players: Array(st.playerCount).fill(null),
    spectators: new Set(),
    game: null, timer: null, state: 'lobby',
    rematch: Array(st.playerCount).fill(false), paused: false, readyTimer: null,
  };
  rooms.set(room.code, room);
  return room;
}
function sanitizeSettings(s) {
  s = s || {};
  return {
    winScore: [1, 5, 10, 15, 21].includes(+s.winScore) ? +s.winScore : 15,
    fps: +s.fps === 30 ? 30 : 25,
    playerCount: +s.playerCount === 4 ? 4 : 2,
    aiDifficulty: ['easy','normal','hard','super'].includes(s.aiDifficulty) ? s.aiDifficulty : 'normal',
  };
}
function roomInfo(room) {
  return {
    code: room.code, state: room.state, settings: room.settings, paused: room.paused,
    playerCount: room.settings.playerCount, hasPassword: false,
    courtW: room.settings.playerCount === 4 ? 576 : 432,
    players: room.players.map(p => p ? { name: p.name, ready: p.ready, online: p.online,
      isAI: !!p.isAI, closed: !!p.closed, difficulty: p.difficulty || null, host: !!p.host } : null),
    rematch: room.rematch.slice(),
  };
}
function broadcast(room, obj) {
  room.players.forEach(p => { if (p) send(p.ws, obj); });
  room.spectators.forEach(ws => send(ws, obj));
}
function broadcastInfo(room) { broadcast(room, { t: 'room', room: roomInfo(room) }); }
/* V3.6: once both players are in the lobby, both must press ready within
   READY_TIMEOUT_MS; on timeout ready flags reset and clients are told so
   they can re-queue instead of staring at a dead lobby. */
function roomStartable(room) {
  if (room.players.some(p => !p)) return false;               // empty human slot waits
  const active = room.players.map((p, i) => ({ p, side: slotSide(room, i) })).filter(x => !x.p.closed);
  return active.some(x => x.side === 0) && active.some(x => x.side === 1);
}
function roomAllReady(room) {
  return roomStartable(room) && room.players.every(p => p.closed || (p.ready && p.online));
}
function armReadyTimer(room) {
  if (room.readyTimer) { clearTimeout(room.readyTimer); room.readyTimer = null; }
  if (room.state !== 'lobby' || !roomStartable(room)) return;
  room.readyTimer = setTimeout(() => {
    room.readyTimer = null;
    if (room.state !== 'lobby') return;
    room.players.forEach(p => { if (p && !p.isAI && !p.closed) p.ready = false; });
    broadcast(room, { t: 'readyTimeout', timeoutMs: READY_TIMEOUT_MS });
    broadcastInfo(room);
    armReadyTimer(room);
  }, READY_TIMEOUT_MS);
  if (room.readyTimer.unref) room.readyTimer.unref();
}

function startGame(room) {
  if (room.state === 'playing') return; // V4.1 double-start guard
  if (room.readyTimer) { clearTimeout(room.readyTimer); room.readyTimer = null; }
  room.game = new Game({ winScore: room.settings.winScore, fps: room.settings.fps,
                         playerCount: room.settings.playerCount,
                         ai: room.players.map(pl => pl && pl.isAI ? (pl.difficulty || room.settings.aiDifficulty) : null),
                         active: room.players.map(pl => !!(pl && !pl.closed)),
                         seed: crypto.randomInt(1, 2 ** 31), server: 0 });
  room.state = 'playing'; room.rematch = room.players.map(pl => !!(pl && (pl.isAI || pl.closed))); room.paused = false;
  room.players.forEach(p => { if (p) { p.input = { x: 0, y: 0 }; p.powerPulse = 0; } });
  broadcast(room, { t: 'start', settings: room.settings, d: Net.encodeState(room.game.serialize()), hash: room.game.hash() });
  broadcastInfo(room);
  if (room.timer) clearInterval(room.timer);
  const stepMs = 1000 / room.settings.fps;
  let last = Date.now(), acc = 0;
  room.timer = setInterval(() => {
    const now = Date.now(); acc += now - last; last = now;
    if (room.paused || room.players.some(p => p && !p.closed && !p.online)) { acc = 0; return; } // hold state during reconnect grace
    let steps = 0;
    while (acc >= stepMs && steps < 5) {
      acc -= stepMs; steps += 1;
      const inputs = room.players.map(p => p
        ? { x: p.input.x, y: p.input.y, p: p.powerPulse ? 1 : 0 } : { x: 0, y: 0, p: 0 });
      room.players.forEach(p => { if (p) p.powerPulse = 0; });
      const events = room.game.step(inputs);
      // V3.3 compact snapshot (arrays, no hash/keys per frame) + input ack
      const msg = { t: 'snap', d: Net.encodeState(room.game.serialize()),
                    ack: room.players.map(p => p ? (p.lastSeq || 0) : 0) };
      if (events.length) msg.ev = events;
      broadcast(room, msg);
      if (room.game.phase === 'ended' && room.state !== 'ended') {
        room.state = 'ended'; broadcastInfo(room);
      }
    }
    if (steps === 5) acc = 0;
  }, Math.max(4, Math.floor(stepMs / 2)));
}
function stopRoom(room) {
  if (room.timer) clearInterval(room.timer);
  if (room.readyTimer) clearTimeout(room.readyTimer);
  rooms.delete(room.code);
}
// expiry sweep: idle lobby rooms, rooms whose players all left beyond grace
setInterval(() => {
  const now = Date.now();
  for (const room of [...rooms.values()]) {
    const anyOnline = room.players.some(p => p && p.online && !p.isAI) || room.spectators.size > 0;
    const allGoneLong = room.players.every(p => !p || (!p.online && now - (p.disconnectedAt || room.createdAt) > RECONNECT_MS));
    if ((!anyOnline && allGoneLong) || (room.state === 'lobby' && now - room.lastActivity > ROOM_IDLE_MS && !anyOnline)) {
      broadcast(room, { t: 'roomClosed', reason: 'expired' });
      stopRoom(room);
    }
  }
}, 1000).unref();

function joinRoom(ws, room, name, spectate, host) {
  const slot = spectate ? -1 : room.players.findIndex(p => !p);
  if (slot === -1) {
    if (spectate) {
      room.spectators.add(ws); ws._room = room; ws._spectator = true;
      send(ws, { t: 'joined', code: room.code, side: -1, spectator: true, room: roomInfo(room),
                 d: room.game ? Net.encodeState(room.game.serialize()) : null });
      return true;
    }
    send(ws, { t: 'error', code: 'roomFull', message: '房間已滿（可改用觀戰加入）' });
    return false;
  }
  const player = { ws, name: String(name || ('玩家' + (slot + 1))).slice(0, 12),
                   token: crypto.randomBytes(12).toString('hex'),
                   ready: false, input: { x: 0, y: 0 }, powerPulse: 0,
                   online: true, disconnectedAt: 0, host: !!host };
  room.players[slot] = player;
  ws._room = room; ws._side = slot; ws._isHost = !!host;
  room.lastActivity = Date.now();
  send(ws, { t: 'joined', code: room.code, side: slot, token: player.token, room: roomInfo(room) });
  room.players.forEach((p, i) => { if (p && i !== slot && !p.isAI)
    send(p.ws, { t: 'playerJoined', side: slot, name: player.name, room: roomInfo(room) }); });
  broadcastInfo(room);
  armReadyTimer(room);
  return true;
}

function fillWithAI(room) {
  let filled = 0;
  room.players.forEach((p, i) => {
    if (!p) {
      room.players[i] = { ws: null, name: '電腦' + (i + 1), token: null, ready: true,
        input: { x: 0, y: 0 }, powerPulse: 0, online: true, disconnectedAt: 0, isAI: true,
        difficulty: room.settings.aiDifficulty };
      room.rematch[i] = true; filled++;
    }
  });
  if (filled) {
    broadcast(room, { t: 'aiFilled', filled, room: roomInfo(room) });
    broadcastInfo(room); armReadyTimer(room);
    if (room.state === 'lobby' && roomAllReady(room)) startGame(room);
  }
  return filled;
}
function validNick(ws, name) {
  const n = String(name || '').trim().slice(0, 12);
  if (!n) { send(ws, { t: 'error', code: 'nickRequired', message: '請先輸入暱稱（必填）' }); return null; }
  return n;
}
const wss = new WebSocketServer({ server, verifyClient: (info, cb) => {
  if (isAuthed(info.req)) cb(true);
  else cb(false, 401, 'unauthorized');
} });
wss.on('connection', ws => {
  ws.isAlive = true;
  // V3.3: disable Nagle so small input/snapshot packets are not held back
  if (ws._socket && ws._socket.setNoDelay) ws._socket.setNoDelay(true);
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    const room = ws._room;
    switch (m.t) {
      case 'create': {
        if (ws._room || queue.includes(ws)) { send(ws, { t: 'error', code: 'alreadyInRoom', message: '你已在房間/配對中，先離開再開新房' }); break; }
        const n = validNick(ws, m.name); if (!n) break;
        // V3.9: room code is digits only; host may pick e.g. 123, blank = auto
        const wanted = String(m.code != null ? m.code : (m.password || '')).trim();
        if (wanted && !validRoomCode(wanted)) {
          send(ws, { t: 'error', code: 'badRoomCode', message: '房碼只能用數字（3–8 位），例如 123' }); break;
        }
        if (wanted && rooms.has(wanted)) {
          send(ws, { t: 'error', code: 'roomCodeTaken', message: '房碼 ' + wanted + ' 已被使用，換一組數字' }); break;
        }
        const r = makeRoom(m.settings, wanted || null);
        joinRoom(ws, r, n, false, true);
        break;
      }
      case 'join': {
        if (ws._room || queue.includes(ws)) { send(ws, { t: 'error', code: 'alreadyInRoom', message: '你已在房間/配對中，先離開再加入' }); break; }
        const n = validNick(ws, m.name); if (!n) break;
        const code = String(m.code || '').trim();
        if (!validRoomCode(code)) {
          send(ws, { t: 'error', code: 'badRoomCode', message: '房碼只能用數字（3–8 位），例如 123' }); break;
        }
        const r = rooms.get(code);
        if (!r) { send(ws, { t: 'error', code: 'roomNotFound', message: '找不到房碼 ' + code + '，請確認數字' }); break; }
        if (!m.spectate && !r.players.some(p => !p)) {
          send(ws, { t: 'error', code: 'roomFull', message: '房間已滿（' + r.settings.playerCount + ' 人），可改用觀戰加入' }); break;
        }
        joinRoom(ws, r, n, !!m.spectate, false);
        break;
      }
      case 'switchTeam': {
        // V4.0: anyone (host or joiner) can switch in lobby: move to empty
        // slot, or swap with AI/closed/human on the other team.
        if (!room || ws._spectator || room.state !== 'lobby') break;
        const me = room.players[ws._side];
        if (!me || me.isAI || me.closed) break;
        const mySide = slotSide(room, ws._side);
        let target = room.players.findIndex((p, i) => !p && slotSide(room, i) !== mySide);
        if (target === -1) target = room.players.findIndex((p, i) => p && (p.isAI || p.closed) && slotSide(room, i) !== mySide);
        if (target === -1) target = room.players.findIndex((p, i) => p && slotSide(room, i) !== mySide);
        if (target === -1) { send(ws, { t: 'error', code: 'noEmptySlot', message: '對面沒有可交換的位置' }); break; }
        const from = ws._side, other = room.players[target];
        room.players[from] = other; room.players[target] = me;
        me.ready = false; ws._side = target;
        if (other && !other.isAI && !other.closed) {
          other.ready = false;
          if (other.ws) { other.ws._side = from; send(other.ws, { t: 'teamSwitched', from: target, side: from, room: roomInfo(room) }); }
        }
        room.lastActivity = Date.now();
        send(ws, { t: 'teamSwitched', from, side: target, room: roomInfo(room) });
        broadcastInfo(room); armReadyTimer(room);
        break;
      }
      case 'setSlot': {
        // V3.9 host: each non-human slot -> AI(easy/normal/hard) / empty / closed
        if (!room || ws._spectator || !ws._isHost || room.state !== 'lobby') break;
        const i = m.slot | 0;
        if (i < 0 || i >= room.players.length) break;
        const cur = room.players[i];
        if (cur && !cur.isAI && !cur.closed) {
          send(ws, { t: 'error', code: 'slotOccupied', message: '該位置有真人，不能更改' }); break;
        }
        if (m.kind === 'empty') room.players[i] = null;
        else if (m.kind === 'closed') room.players[i] = { ws: null, name: '（關閉）', token: null,
          ready: true, input: { x: 0, y: 0 }, powerPulse: 0, online: true, disconnectedAt: 0, closed: true };
        else if (m.kind === 'ai') {
          const d = ['easy', 'normal', 'hard'].includes(m.difficulty) ? m.difficulty : 'normal';
          room.players[i] = { ws: null, name: '電腦' + (i + 1), token: null, ready: true,
            input: { x: 0, y: 0 }, powerPulse: 0, online: true, disconnectedAt: 0, isAI: true, difficulty: d };
        } else break;
        room.rematch[i] = !!(room.players[i] && (room.players[i].isAI || room.players[i].closed));
        room.lastActivity = Date.now();
        broadcastInfo(room); armReadyTimer(room);
        if (roomAllReady(room)) startGame(room);
        break;
      }
      case 'fillAI': {
        if (!room || ws._spectator || !ws._isHost || room.state !== 'lobby') break;
        fillWithAI(room);
        break;
      }
      case 'quick': {
        if (ws._room) { send(ws, { t: 'error', code: 'alreadyInRoom', message: '你已在房間中，先離開再快速配對' }); break; }
        if (queue.includes(ws)) { send(ws, { t: 'queued', waiting: 1, need: ws._settings ? ws._settings.playerCount : 2, timeoutMs: QUEUE_TIMEOUT_MS }); break; }
        const n = validNick(ws, m.name); if (!n) break;
        ws._name = n;
        ws._settings = sanitizeSettings(m.settings);
        // drop stale queue entries
        for (let i = queue.length - 1; i >= 0; i--) if (queue[i].readyState !== 1) queue.splice(i, 1);
        const need = ws._settings.playerCount;
        const waiting = queue.filter(q => q !== ws && q._settings && q._settings.playerCount === need);
        if (waiting.length + 1 >= need) {
          const group = waiting.slice(0, need - 1).concat([ws]);
          group.forEach(q => {
            const i = queue.indexOf(q); if (i >= 0) queue.splice(i, 1);
            if (q._queueTimer) { clearTimeout(q._queueTimer); q._queueTimer = null; }
          });
          const r = makeRoom(group[0]._settings);
          group.forEach((q, qi) => joinRoom(q, r, q._name, false, qi === 0));
          broadcast(r, { t: 'matched', code: r.code, room: roomInfo(r) });
          broadcastInfo(r);
        } else {
          if (!queue.includes(ws)) {
            queue.push(ws);
            if (ws._queueTimer) clearTimeout(ws._queueTimer);
            ws._queueTimer = setTimeout(() => {
              const i = queue.indexOf(ws); if (i >= 0) queue.splice(i, 1);
              ws._queueTimer = null;
              if (ws._settings && ws._settings.playerCount === 4 && ws.readyState === 1) {
                // 4P quick match: not enough humans in time -> fill with AI
                const mates = queue.filter(q => q._settings && q._settings.playerCount === 4);
                const group = [ws].concat(mates.slice(0, 3));
                group.forEach(q => { const j = queue.indexOf(q); if (j >= 0) queue.splice(j, 1);
                  if (q._queueTimer) { clearTimeout(q._queueTimer); q._queueTimer = null; } });
                const r = makeRoom(ws._settings);
                group.forEach((q, qi) => joinRoom(q, r, q._name, false, qi === 0));
                fillWithAI(r);
                broadcast(r, { t: 'matched', code: r.code, room: roomInfo(r), aiFilled: true });
                broadcastInfo(r);
              } else send(ws, { t: 'queueTimeout', timeoutMs: QUEUE_TIMEOUT_MS });
            }, QUEUE_TIMEOUT_MS);
            if (ws._queueTimer.unref) ws._queueTimer.unref();
          }
          send(ws, { t: 'queued', waiting: queue.filter(q => q._settings && q._settings.playerCount === need).length, need, timeoutMs: QUEUE_TIMEOUT_MS });
        }
        break;
      }
      case 'cancelQuick': {
        const i = queue.indexOf(ws); if (i >= 0) queue.splice(i, 1);
        if (ws._queueTimer) { clearTimeout(ws._queueTimer); ws._queueTimer = null; }
        send(ws, { t: 'queueCancelled' });
        break;
      }
      case 'reconnect': {
        const r = rooms.get(String(m.code || '').toUpperCase().trim());
        if (!r) { send(ws, { t: 'error', code: 'roomNotFound', message: '房間不存在或已過期，無法重連' }); break; }
        const slot = r.players.findIndex(p => p && p.token === m.token);
        if (slot === -1) { send(ws, { t: 'error', code: 'badToken', message: '重連憑證無效' }); break; }
        const p = r.players[slot];
        if (p.ws && p.ws !== ws) { const old = p.ws; old._room = null; old._side = -1;
          try { old.close(4001, 'replaced'); } catch (e) {} } // V4.1 no double control
        p.ws = ws; p.online = true; p.disconnectedAt = 0;
        ws._room = r; ws._side = slot; ws._isHost = !!p.host;
        send(ws, { t: 'rejoined', code: r.code, side: slot, room: roomInfo(r),
                   d: r.game ? Net.encodeState(r.game.serialize()) : null, hash: r.game ? r.game.hash() : null });
        broadcast(r, { t: 'opponentBack', side: slot });
        broadcastInfo(r);
        armReadyTimer(r);
        break;
      }
      case 'ready': {
        if (!room || ws._spectator || room.state !== 'lobby' || !room.players[ws._side]) break;
        room.players[ws._side].ready = !!m.ready;
        room.lastActivity = Date.now();
        broadcastInfo(room);
        if (room.state === 'lobby' && roomAllReady(room)) startGame(room);
        break;
      }
      case 'settings': {
        if (!room || !ws._isHost || room.state === 'playing') break;
        const ns = sanitizeSettings(m.settings);
        ns.playerCount = room.settings.playerCount; // room size fixed at creation
        room.settings = ns;
        broadcastInfo(room);
        break;
      }
      case 'input': {
        if (!room || ws._spectator || !room.players[ws._side]) break;
        const p = room.players[ws._side];
        p.input.x = Math.max(-1, Math.min(1, m.x | 0));
        p.input.y = Math.max(-1, Math.min(1, m.y | 0));
        if (m.p) p.powerPulse = 1;   // edge-triggered pulse, consumed by next logic frame
        if (typeof m.seq === 'number') p.lastSeq = m.seq;
        break;
      }
      case 'pause': {
        if (!room || ws._spectator || room.state !== 'playing') break;
        room.paused = !!m.paused;
        broadcast(room, { t: 'paused', paused: room.paused, by: ws._side });
        broadcastInfo(room);
        break;
      }
      case 'rematch': {
        if (!room || ws._spectator || room.state !== 'ended' || !room.players[ws._side]) break;
        room.rematch[ws._side] = !!m.agree;
        broadcastInfo(room);
        if (room.rematch.every(Boolean) && room.players.every(p => p && (p.closed || p.online))) {
          room.players.forEach(p => { p.ready = true; });
          startGame(room);
        }
        break;
      }
      case 'ping': send(ws, { t: 'pong', ts: m.ts, serverTime: Date.now() }); break;
      case 'leave': {
        detach(ws, true);
        break;
      }
    }
  });
  ws.on('close', () => detach(ws, false));
});

function detach(ws, explicit) {
  const i = queue.indexOf(ws); if (i >= 0) queue.splice(i, 1);
  if (ws._queueTimer) { clearTimeout(ws._queueTimer); ws._queueTimer = null; }
  const room = ws._room;
  if (!room) return;
  ws._room = null;
  if (ws._spectator) { room.spectators.delete(ws); return; }
  const p = room.players[ws._side];
  if (!p || p.ws !== ws) return;   // already replaced by reconnect
  if (explicit) {
    const leftSide = ws._side, leftName = p.name;
    if (room.timer) { clearInterval(room.timer); room.timer = null; }
    room.game = null; room.state = 'lobby'; room.paused = false;
    room.players.forEach(q => { if (q && !q.isAI && !q.closed) q.ready = false; });
    room.rematch = room.players.map(q => !!(q && (q.isAI || q.closed)));
    room.players[ws._side] = null;
    if (room.readyTimer) { clearTimeout(room.readyTimer); room.readyTimer = null; }
    if (p.host) { const nh = room.players.find(q => q && !q.isAI && !q.closed);
      if (nh) { nh.host = true; if (nh.ws) nh.ws._isHost = true; } }
    room.players.forEach(q => { if (q && !q.isAI && !q.closed) send(q.ws, { t: 'opponentLeftLobby', side: leftSide, name: leftName, room: roomInfo(room) }); });
    broadcastInfo(room);
    if (room.players.every(x => !x)) stopRoom(room);
    return;
  }
  // keep slot + game state for reconnect grace period
  p.online = false; p.disconnectedAt = Date.now(); p.ready = room.state === 'playing' ? p.ready : false;
  broadcast(room, { t: 'opponentLeft', side: ws._side, graceMs: RECONNECT_MS });
  broadcastInfo(room);
}

setInterval(() => {
  wss.clients.forEach(ws => {
    if (!ws.isAlive) return ws.terminate();
    ws.isAlive = false; ws.ping();
  });
}, 15000).unref();

server.listen(PORT, () => console.log('shige-beach-volleyball-v4.1 listening on ' + PORT));
module.exports = { server, rooms };
