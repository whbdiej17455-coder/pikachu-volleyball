// 皮卡丘打排球 連線版 V2 — 客戶端
// 畫面以原版 432x304 像素畫布繪製後放大（image-rendering: pixelated），
// 精靈圖為自行繪製的像素圖，音效為 WebAudio 合成（非原版音檔）。
// 玩法致敬 1997 SACHI SOFT《対戦ぴかちゅ〜》與 gorisanson 線上重製版，
// 未複製其程式碼/素材/音檔。僅供私人朋友遊玩，請勿公開宣傳或收費。
const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');
ctx.imageSmoothingEnabled = false;
const $ = (id) => document.getElementById(id);
const statusEl = $('status');
const W = 432, H = 304, GROUND = 266; // 伺服器 960x540 座標映射
const SX = W / 960, SY = H / 540;
const mx = (x) => x * SX, my = (y) => y * SY;

let ws = null, mySlot = -1, roomCode = '', mode = '';
let state = null, prevState = null;
const render = { ball: { x: 216, y: 170 }, players: [{ x: 108, y: GROUND }, { x: 324, y: GROUND }] };
const input = { left: false, right: false, jump: false, hit: false, down: false };
let lastSent = '';
function setStatus(t) { statusEl.textContent = t; }

// ---------- 合成音效 ----------
let audioCtx = null, muted = false;
function beep(freq, dur, type = 'square', vol = 0.12, slideTo = null, delay = 0) {
  if (muted) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const t0 = audioCtx.currentTime + delay;
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g).connect(audioCtx.destination);
    o.start(t0); o.stop(t0 + dur + 0.02);
  } catch (e) { /* 無音效裝置時靜默 */ }
}
const sfx = {
  hit: () => beep(520, 0.09, 'square', 0.10, 240),
  spike: () => { beep(900, 0.16, 'sawtooth', 0.13, 140); beep(150, 0.12, 'triangle', 0.16, 60); },
  bounce: () => beep(300, 0.07, 'triangle', 0.08, 180),
  point: () => { beep(1320, 0.12, 'square', 0.10); beep(1760, 0.18, 'square', 0.10, null, 0.12); },
  whistle: () => { beep(2300, 0.10, 'square', 0.06); beep(2300, 0.16, 'square', 0.06, null, 0.14); },
  pika: () => { beep(1560, 0.08, 'sine', 0.14, 2100); beep(1900, 0.10, 'sine', 0.14, 1300, 0.09); },
  win: () => [1046, 1318, 1568, 2093].forEach((f, i) => beep(f, 0.16, 'square', 0.10, null, i * 0.13)),
};
$('btnMute').onclick = () => { muted = !muted; $('btnMute').textContent = muted ? '🔇 音效：關' : '🔊 音效：開'; if (!muted) sfx.pika(); };

function detectEvents(prev, cur) {
  if (!prev || !cur) return;
  if (cur.score[0] + cur.score[1] > prev.score[0] + prev.score[1]) {
    sfx.point(); sfx.pika();
    if (cur.phase === 'over') setTimeout(sfx.win, 350);
  }
  if (prev.phase !== 'play' && cur.phase === 'play') sfx.whistle();
  // 球速突變 = 擊球/殺球
  const dvx = Math.abs(cur.ball.vx - prev.ball.vx), dvy = Math.abs(cur.ball.vy - prev.ball.vy);
  if (cur.phase === 'play' && (dvx > 6 || dvy > 9)) {
    if (Math.abs(cur.ball.vx) > 10 || cur.ball.vy > 5) sfx.spike(); else sfx.hit();
  }
}

// ---------- 連線 ----------
function connect(onOpen) {
  if (ws && ws.readyState === 1) return onOpen();
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}`);
  ws.onopen = onOpen;
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.t === 'joined') {
      mySlot = msg.slot; roomCode = msg.code; mode = msg.mode;
      $('gameBtns').style.display = 'flex';
      $('touch').classList.add('on');
      sfx.pika();
      if (mode === 'online' && mySlot === 0) {
        const url = `${location.origin}${location.pathname}?room=${roomCode}`;
        $('shareUrl').value = url;
        $('share').style.display = 'flex';
        setStatus(`房間 ${roomCode} 已建立，你是 1P（左邊）。把連結傳給朋友，等他進來就開打！`);
      } else if (mode === 'online') setStatus(`已加入房間 ${roomCode}，你是 2P（右邊），開打！`);
      else setStatus('單人模式：你左邊，電腦右邊，開打！');
    } else if (msg.t === 'opponent-joined') { setStatus('朋友進來了，開打！你是 1P（左邊）'); sfx.pika(); }
    else if (msg.t === 'opponent-left') setStatus('⚠ 對手斷線了。可以按「離開房間」重新開房，或等朋友用原連結重進（房號不變）');
    else if (msg.t === 'error') setStatus('⚠ ' + msg.message);
    else if (msg.t === 'state') { detectEvents(state, msg); state = msg; }
  };
  ws.onclose = () => { if (roomCode) setStatus('⚠ 連線中斷，請重新整理頁面'); };
}
function send(obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }
$('btnCreate').onclick = () => connect(() => send({ t: 'create' }));
$('btnSingle').onclick = () => connect(() => send({ t: 'single' }));
$('btnJoin').onclick = () => {
  const code = $('codeIn').value.trim().toUpperCase();
  if (code.length !== 4) return setStatus('請輸入 4 碼房號');
  connect(() => send({ t: 'join', code }));
};
$('btnCopy').onclick = async () => {
  try { await navigator.clipboard.writeText($('shareUrl').value); } catch { $('shareUrl').select(); document.execCommand('copy'); }
  setStatus('連結已複製，傳給朋友吧！');
};
$('btnPause').onclick = () => send({ t: 'pause' });
$('btnRematch').onclick = () => send({ t: 'rematch' });
$('btnLeave').onclick = () => location.href = location.pathname;
const qRoom = new URLSearchParams(location.search).get('room');
if (qRoom) { $('codeIn').value = qRoom.toUpperCase(); connect(() => send({ t: 'join', code: qRoom.toUpperCase() })); }

// ---------- 輸入 ----------
const KEYMAP = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'jump', KeyW: 'jump', ArrowDown: 'down', KeyS: 'down',
  KeyZ: 'hit', Space: 'hit', KeyX: 'hit',
};
addEventListener('keydown', (e) => { const k = KEYMAP[e.code]; if (k) { input[k] = true; e.preventDefault(); } });
addEventListener('keyup', (e) => { const k = KEYMAP[e.code]; if (k) { input[k] = false; e.preventDefault(); } });
for (const btn of document.querySelectorAll('.tbtn')) {
  const k = btn.dataset.k;
  const on = (e) => { e.preventDefault(); input[k] = true; };
  const off = (e) => { e.preventDefault(); input[k] = false; };
  btn.addEventListener('pointerdown', on);
  btn.addEventListener('pointerup', off);
  btn.addEventListener('pointerleave', off);
  btn.addEventListener('pointercancel', off);
}
setInterval(() => {
  const s = JSON.stringify(input);
  if (s !== lastSent && roomCode) { lastSent = s; send({ t: 'input', ...input }); }
}, 16);

// ---------- 像素精靈（自行繪製，32x30，面朝右） ----------
const PAL = { K: '#2b2b2b', Y: '#ffd83d', y: '#f0b429', W: '#ffffff', R: '#e63946', B: '#8a5a2b', O: '#7a4a00' };
const SPRITE = [
'KK........................KK....',
'KYYK......................KYYK..',
'.KYYYK..................KYYYK...',
'..KYYYYK...............KYYYYK...',
'...KYYYYYK............KYYYYYK...',
'....KYYYYYYKKKKKKKKKYYYYYYK.....',
'..KYYYYYYYYYYYYYYYYYYYYK........',
'...KYYYYYYYYYYYYYYYYYYK.........',
'..KYYYYYYYYYYYYYYYYYYYYK........',
'.KYYKKYYYYYYYYYYYYKKYYYK........',
'.KYKWKYYYYYYYYYYYYKWKYYK........',
'.KYYKKYYYYYYYYYYYYKKYYYK........',
'KRRRYYYYYYYYOOYYYYYYYYRRRK......',
'KRRRRYYYYYYYYYYYYYYRRRRK........',
'.KRRRYYYYYYYYYYYYYYRRRK.........',
'..KYYYYYYYYYYYYYYYYYYK..........',
'...KYYYYYYYYYYYYYYYYK...........',
'..KYYYKYYYYYYYYYYKYYYK..........',
'.KYYYYYKYYYYYYYYKYYYYYK.........',
'.KYYYYYK.YYYYYY.KYYYYYK.........',
'..KYYYK..YYYYYY..KYYYK..........',
'...KKK...YYYYYY...KKK...........',
'........KYYYYYYK................',
'.......KYYYYYYYYK...............',
'......KYYYYYYYYYYK..............',
'.....KYYKYYYYYYKYYK.............',
'....KYYYK.KKKK.KYYYK............',
'...KYYYYK....KYYYYK.............',
'..KYYYYYYK..KYYYYYYK............',
'..KKKKKKKK..KKKKKKKK............',
];
const spriteCache = {};
function spriteCanvas(flip) {
  const key = flip ? 'f' : 'n';
  if (spriteCache[key]) return spriteCache[key];
  const c = document.createElement('canvas'); c.width = 32; c.height = 30;
  const g = c.getContext('2d');
  SPRITE.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      if (PAL[ch]) { g.fillStyle = PAL[ch]; g.fillRect(flip ? 31 - x : x, y, 1, 1); }
    });
  });
  spriteCache[key] = c;
  return c;
}
function drawTail(x, y, face, wag) {
  // 閃電尾巴（像素階梯）
  ctx.fillStyle = '#f0b429';
  const d = -face, w = wag ? 2 : 0;
  const seg = [[0, 0, 10, 5], [6, -6, 12, 6], [2, -12, 14, 6], [10, -20, 12, 7]];
  for (const [dx, dy, wdt, hgt] of seg) ctx.fillRect(Math.round(x + d * (14 + dx) - (d < 0 ? wdt : 0)), Math.round(y - 14 + dy - w), wdt, hgt);
  ctx.fillStyle = '#8a5a2b';
  ctx.fillRect(Math.round(x + d * 12 - (d < 0 ? 6 : 0)), Math.round(y - 16), 6, 6);
}
function drawMouse(x, y, p, t, isMe, pose) {
  ctx.fillStyle = 'rgba(140,95,30,.35)';
  ctx.beginPath(); ctx.ellipse(x, GROUND + 4, 20, 4, 0, 0, 7); ctx.fill();
  const flip = p.face < 0;
  const img = spriteCanvas(flip);
  const SW = 64, SH = 60;
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  let bob = 0, rot = 0, squash = 1;
  if (pose === 'run') bob = -Math.abs(Math.sin(t / 60)) * 3;
  if (pose === 'dive') rot = p.diveDir * 1.35;
  if (pose === 'fall') { rot = p.diveDir * 1.5; squash = 0.82; }
  if (pose === 'win') bob = -Math.abs(Math.sin(t / 130)) * 10;
  if (pose === 'lose') squash = 0.88;
  ctx.rotate(rot); ctx.scale(1, squash); ctx.translate(0, bob);
  drawTail(0, 0, p.face, Math.floor(t / 240) % 2 === 0);
  ctx.drawImage(img, -SW / 2, -SH, SW, SH);
  // 擊球手臂 + 衝擊星
  if (p.hitFlash > 0) {
    ctx.fillStyle = '#ffd83d';
    ctx.fillRect(p.face > 0 ? 18 : -38, -44, 20, 8);
    ctx.fillStyle = '#fff';
    const sx = p.face * 42, sy = -46;
    ctx.fillRect(sx - 2, sy - 9, 4, 18); ctx.fillRect(sx - 9, sy - 2, 18, 4);
    ctx.fillStyle = '#ffe45e'; ctx.fillRect(sx - 4, sy - 4, 8, 8);
  }
  if (pose === 'fall') { // 眼睛打叉
    ctx.strokeStyle = '#2b2b2b'; ctx.lineWidth = 2;
    for (const ex of [-13, 13]) {
      ctx.beginPath();
      ctx.moveTo(ex - 4, -52); ctx.lineTo(ex + 4, -44);
      ctx.moveTo(ex + 4, -52); ctx.lineTo(ex - 4, -44);
      ctx.stroke();
    }
  }
  ctx.restore();
  if (isMe) {
    ctx.fillStyle = '#e63946';
    const ay = y - SH - 12 + Math.sin(t / 200) * 2;
    ctx.beginPath(); ctx.moveTo(x - 6, ay); ctx.lineTo(x + 6, ay); ctx.lineTo(x, ay + 8); ctx.closePath(); ctx.fill();
  }
}

// ---------- 背景（像素風） ----------
function px(x, y, w, h, c) { ctx.fillStyle = c; ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }
function drawBackground(t) {
  const bands = ['#4aa8e8', '#5db4ee', '#74c2f2', '#8fd0f6', '#aadefa'];
  bands.forEach((c, i) => px(0, i * 42, W, 42, c));
  // 太陽
  px(388, 14, 26, 26, '#ffe45e'); px(392, 10, 18, 34, '#ffe45e'); px(384, 18, 34, 18, '#ffe45e');
  // 雲（像素塊）
  ctx.fillStyle = '#ffffff';
  for (const [cx, cy, s] of [[60, 34, 1], [190, 22, 0.7], [320, 48, 0.85]]) {
    const x = ((cx + t * 0.008 * s) % 500) - 40;
    px(x, cy, 52 * s, 10 * s, '#fff'); px(x + 10 * s, cy - 8 * s, 30 * s, 8 * s, '#fff'); px(x + 6 * s, cy + 10 * s, 38 * s, 6 * s, '#eaf6ff');
  }
  // 富士山（中央遠景）
  ctx.fillStyle = '#7a9cc4';
  ctx.beginPath(); ctx.moveTo(116, 208); ctx.lineTo(196, 116); ctx.lineTo(236, 116); ctx.lineTo(316, 208); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.moveTo(182, 132); ctx.lineTo(196, 116); ctx.lineTo(236, 116); ctx.lineTo(250, 132);
  ctx.lineTo(238, 126); ctx.lineTo(228, 134); ctx.lineTo(216, 126); ctx.lineTo(204, 134); ctx.lineTo(194, 126); ctx.closePath(); ctx.fill();
  // 海
  px(0, 208, W, 34, '#2e9bc6'); px(0, 208, W, 4, '#7fd0e8');
  ctx.fillStyle = 'rgba(255,255,255,.8)';
  for (let i = 0; i < 26; i++) {
    const wx = (i * 37 + Math.floor(t / 90 + i) % 3 * 4) % W;
    px(wx, 216 + (i % 4) * 6, 12, 2, 'rgba(255,255,255,.8)');
  }
  // 沙灘
  px(0, 242, W, H - 242, '#ffe3a1'); px(0, 242, W, 5, '#fff3cf');
  ctx.fillStyle = '#e8c87a';
  for (let i = 0; i < 70; i++) px((i * 61) % W, 250 + (i * 29) % 48, 3, 2, '#e8c87a');
  // 球場線
  px(14, GROUND + 8, W - 28, 3, '#ffffff');
  px(14, GROUND + 8, 3, 22, '#ffffff'); px(W - 17, GROUND + 8, 3, 22, '#ffffff');
  px(14, GROUND + 28, W - 28, 3, '#ffffff');
}
function drawNet() {
  const nx = W / 2, top = my(322);
  px(nx - 3, top - 8, 6, GROUND - top + 10, '#8a5a2b');       // 網柱
  px(nx - 5, top - 12, 10, 6, '#ffffff');                      // 柱頭
  ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = 1;
  for (let y = top; y <= GROUND; y += 7) { ctx.beginPath(); ctx.moveTo(nx - 13, y); ctx.lineTo(nx + 13, y); ctx.stroke(); }
  for (let x = nx - 13; x <= nx + 13; x += 6) { ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, GROUND); ctx.stroke(); }
  px(nx - 15, top - 4, 30, 5, '#e63946');                      // 網頂紅帶
}
function drawBall(x, y, spin) {
  ctx.fillStyle = 'rgba(140,95,30,.3)';
  ctx.beginPath(); ctx.ellipse(x, GROUND + 4, 13, 3.5, 0, 0, 7); ctx.fill();
  ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.rotate(spin);
  ctx.fillStyle = '#fff'; ctx.strokeStyle = '#8a8a8a'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(0, 0, 17, 0, 7); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = '#e63946'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(0, 0, 11, -0.5, 1.4); ctx.stroke();
  ctx.strokeStyle = '#3b7dd8';
  ctx.beginPath(); ctx.arc(0, 0, 11, Math.PI - 0.5, Math.PI + 1.4); ctx.stroke();
  ctx.restore();
}
function bigText(txt, x, y, size, color, align = 'center') {
  ctx.font = `900 ${size}px "PingFang TC","Microsoft JhengHei",sans-serif`;
  ctx.textAlign = align; ctx.lineWidth = Math.max(3, size / 7);
  ctx.strokeStyle = 'rgba(90,59,0,.9)'; ctx.strokeText(txt, x, y);
  ctx.fillStyle = color; ctx.fillText(txt, x, y);
}
function poseOf(p, i) {
  if (!state) return 'stand';
  if (state.phase === 'over') return state.winner === i ? 'win' : 'lose';
  if (p.dive) return p.diveT > 14 ? 'dive' : 'fall';
  if (p.air) return 'jump';
  if (p.moving) return 'run';
  return 'stand';
}

function frame(t) {
  drawBackground(t);
  if (state) {
    const L = 0.5;
    render.ball.x += (mx(state.ball.x) - render.ball.x) * L;
    render.ball.y += (my(state.ball.y) - render.ball.y) * L;
    state.players.forEach((p, i) => {
      render.players[i].x += (mx(p.x) - render.players[i].x) * L;
      render.players[i].y += (my(p.y) - render.players[i].y) * L;
    });
    drawNet();
    state.players.forEach((p, i) => drawMouse(render.players[i].x, render.players[i].y, p, t, i === mySlot, poseOf(p, i)));
    drawBall(render.ball.x, render.ball.y, state.ball.spin);
    // 比分大字（原版上方兩側）
    bigText(String(state.score[0]), 128, 46, 40, '#ffffff');
    bigText(String(state.score[1]), 304, 46, 40, '#ffffff');
    ctx.font = '700 12px sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#123';
    ctx.fillText(mode === 'single' ? '你' : '1P', 128, 62);
    ctx.fillText(mode === 'single' ? '電腦' : '2P', 304, 62);
    if (state.phase === 'waiting') bigText('等待朋友加入…', W / 2, 130, 24, '#ffe45e');
    else if (state.phase === 'serve') bigText(state.server === mySlot ? '你的發球！按擊球' : '對方發球', W / 2, 86, 19, '#ffffff');
    else if (state.phase === 'point') bigText(state.lastScorer === mySlot ? '得分！⚡' : '對方得分', W / 2, 110, 26, '#ffe45e');
    else if (state.phase === 'over') {
      bigText(state.winner === mySlot ? '🎉 你贏了！' : '對方獲勝', W / 2, 120, 34, '#ffe45e');
      bigText('按下方「再來一局」重打', W / 2, 148, 15, '#ffffff');
    }
    if (state.paused) bigText('⏸ 暫停中', W / 2, 140, 30, '#ffffff');
  } else {
    // 選單畫面（仿原版日文選單風格，繁中）
    drawNet();
    const idle = { face: 1, dive: false, diveDir: 0, hitFlash: 0 };
    drawMouse(96, GROUND, idle, t, false, 'stand');
    drawMouse(336, GROUND, { ...idle, face: -1 }, t, false, 'stand');
    drawBall(W / 2, 196 + Math.sin(t / 280) * 8, t / 500);
    bigText('皮卡丘打排球', W / 2, 58, 40, '#ffe45e');
    bigText('～ 連線對戰 ～', W / 2, 84, 17, '#ffffff');
    const items = ['▶ 1人でぴかちゅ〜（單人打電腦）', '▶ 連線對戰（開房邀朋友）', '▶ 操作：←→移動 ↑跳 Z擊球 ↓下壓'];
    items.forEach((s, i) => bigText(s, W / 2, 118 + i * 24, 15, i === 1 ? '#ffe45e' : '#ffffff'));
    bigText('用下方按鈕開始', W / 2, 200, 13, '#ffffff');
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
