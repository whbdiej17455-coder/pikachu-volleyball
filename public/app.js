// 客戶端：只送按鍵、收伺服器狀態渲染（插值平滑）
const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');
const $ = (id) => document.getElementById(id);
const statusEl = $('status');

let ws = null, mySlot = -1, roomCode = '', mode = '';
let state = null;
const render = { ball: { x: 240, y: 300, spin: 0 }, players: [{ x: 240, y: 472 }, { x: 720, y: 472 }] };
const input = { left: false, right: false, jump: false, hit: false };
let lastSent = '';

function setStatus(t) { statusEl.textContent = t; }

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
      if (mode === 'online' && mySlot === 0) {
        const url = `${location.origin}${location.pathname}?room=${roomCode}`;
        $('shareUrl').value = url;
        $('share').style.display = 'flex';
        setStatus(`房間 ${roomCode} 已建立，你是 1P（左邊）。把連結傳給朋友，等他進來就開打！`);
      } else if (mode === 'online') {
        setStatus(`已加入房間 ${roomCode}，你是 2P（右邊），開打！`);
      } else {
        setStatus('單人模式：你左邊，電腦右邊，開打！');
      }
    } else if (msg.t === 'opponent-joined') {
      setStatus('朋友進來了，開打！你是 1P（左邊）');
    } else if (msg.t === 'opponent-left') {
      setStatus('⚠ 對手斷線了。可以按「離開房間」重新開房，或等朋友用原連結重進（房號不變）');
    } else if (msg.t === 'error') {
      setStatus('⚠ ' + msg.message);
    } else if (msg.t === 'state') {
      state = msg;
    }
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
  try { await navigator.clipboard.writeText($('shareUrl').value); setStatus('連結已複製，傳給朋友吧！'); }
  catch { $('shareUrl').select(); document.execCommand('copy'); setStatus('連結已複製，傳給朋友吧！'); }
};
$('btnPause').onclick = () => send({ t: 'pause' });
$('btnRematch').onclick = () => send({ t: 'rematch' });
$('btnLeave').onclick = () => location.href = location.pathname;

// 連結帶房號自動加入
const qRoom = new URLSearchParams(location.search).get('room');
if (qRoom) { $('codeIn').value = qRoom.toUpperCase(); connect(() => send({ t: 'join', code: qRoom.toUpperCase() })); }

// ---------- 輸入 ----------
const KEYMAP = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'jump', KeyW: 'jump', KeyZ: 'hit', Space: 'hit', KeyX: 'hit',
};
addEventListener('keydown', (e) => {
  const k = KEYMAP[e.code];
  if (k) { input[k] = true; e.preventDefault(); }
});
addEventListener('keyup', (e) => {
  const k = KEYMAP[e.code];
  if (k) { input[k] = false; e.preventDefault(); }
});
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

// ---------- 繪圖 ----------
const clouds = [{ x: 120, y: 70, s: 1 }, { x: 430, y: 48, s: 0.7 }, { x: 760, y: 84, s: 1.15 }];
function drawBackground(t) {
  const sky = ctx.createLinearGradient(0, 0, 0, 540);
  sky.addColorStop(0, '#6ec6ff'); sky.addColorStop(0.62, '#cdeffd'); sky.addColorStop(0.63, '#3fa7d6'); sky.addColorStop(0.78, '#7fd0e8'); sky.addColorStop(0.79, '#ffe9a8'); sky.addColorStop(1, '#ffd97a');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, 960, 540);
  // 太陽
  ctx.fillStyle = '#fff3a0'; ctx.beginPath(); ctx.arc(872, 66, 34, 0, 7); ctx.fill();
  ctx.fillStyle = '#ffe45e'; ctx.beginPath(); ctx.arc(872, 66, 27, 0, 7); ctx.fill();
  // 雲
  ctx.fillStyle = 'rgba(255,255,255,.92)';
  for (const c of clouds) {
    const x = ((c.x + t * 0.012 * c.s) % 1080) - 60;
    ctx.beginPath();
    ctx.ellipse(x, c.y, 46 * c.s, 18 * c.s, 0, 0, 7);
    ctx.ellipse(x - 30 * c.s, c.y + 6, 30 * c.s, 13 * c.s, 0, 0, 7);
    ctx.ellipse(x + 32 * c.s, c.y + 6, 32 * c.s, 14 * c.s, 0, 0, 7);
    ctx.fill();
  }
  // 海浪
  ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 3;
  for (let i = 0; i < 7; i++) {
    const y = 352 + i * 11, off = Math.sin(t / 500 + i) * 14;
    ctx.beginPath();
    for (let x = 0; x <= 960; x += 48) ctx.arc(x + off, y, 16, Math.PI, 0);
    ctx.stroke();
  }
  // 沙灘球場線
  ctx.strokeStyle = 'rgba(190,140,60,.55)'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(24, 472); ctx.lineTo(936, 472); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,.65)';
  ctx.beginPath(); ctx.moveTo(70, 508); ctx.lineTo(890, 508); ctx.stroke();
}
function drawNet() {
  ctx.fillStyle = '#8a5a2b';
  ctx.fillRect(474, 312, 12, 164);
  ctx.fillStyle = '#fff';
  ctx.fillRect(470, 306, 20, 14);
  ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 1.6;
  for (let y = 322; y <= 472; y += 15) { ctx.beginPath(); ctx.moveTo(458, y); ctx.lineTo(502, y); ctx.stroke(); }
  for (let x = 458; x <= 502; x += 11) { ctx.beginPath(); ctx.moveTo(x, 322); ctx.lineTo(x, 472); ctx.stroke(); }
  ctx.fillStyle = '#e33'; ctx.fillRect(456, 318, 48, 7);
}
function drawMouse(x, y, face, dive, diveDir, air, moving, t, isMe) {
  // 影子
  ctx.fillStyle = 'rgba(120,80,20,.28)';
  ctx.beginPath(); ctx.ellipse(x, 478, 34, 7, 0, 0, 7); ctx.fill();
  ctx.save();
  ctx.translate(x, y);
  if (dive) ctx.rotate(diveDir * 1.25);
  ctx.scale(face, 1);
  const bob = moving && !air && !dive ? Math.abs(Math.sin(t / 70)) * 4 : 0;
  ctx.translate(0, -bob);
  // 閃電尾巴
  ctx.fillStyle = '#f7c948'; ctx.strokeStyle = '#b97e10'; ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-22, -26); ctx.lineTo(-46, -34); ctx.lineTo(-34, -44); ctx.lineTo(-56, -58);
  ctx.lineTo(-30, -56); ctx.lineTo(-38, -46); ctx.lineTo(-20, -40); ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#8a5a2b'; ctx.fillRect(-26, -34, 8, 10);
  // 耳朵
  for (const s of [-1, 1]) {
    ctx.save(); ctx.translate(s * 13, -72); ctx.rotate(s * 0.55);
    ctx.fillStyle = '#ffd83d';
    ctx.beginPath(); ctx.ellipse(0, -20, 8, 27, 0, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#333';
    ctx.beginPath(); ctx.ellipse(0, -40, 7, 10, 0, 0, 7); ctx.fill();
    ctx.restore();
  }
  // 身體
  ctx.fillStyle = '#ffd83d';
  ctx.beginPath(); ctx.ellipse(0, -34, 30, 34, 0, 0, 7); ctx.fill(); ctx.stroke();
  // 腳
  ctx.fillStyle = '#f7c948';
  ctx.beginPath(); ctx.ellipse(16, -4, 15, 6, 0, 0, 7); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(-14, -4, 15, 6, 0, 0, 7); ctx.fill(); ctx.stroke();
  // 手
  ctx.fillStyle = '#ffd83d';
  const armY = air ? -58 : -34;
  ctx.beginPath(); ctx.ellipse(27, armY, 13, 7, -0.5, 0, 7); ctx.fill(); ctx.stroke();
  // 紅臉頰
  ctx.fillStyle = '#e63946';
  ctx.beginPath(); ctx.arc(20, -46, 8, 0, 7); ctx.fill();
  // 眼睛與嘴
  ctx.fillStyle = '#222';
  ctx.beginPath(); ctx.arc(13, -60, 4.6, 0, 7); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(14.6, -61.6, 1.7, 0, 7); ctx.fill();
  ctx.strokeStyle = '#7a4a00'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(24, -52, 5, 0.15 * Math.PI, 0.75 * Math.PI); ctx.stroke();
  // 鼻子
  ctx.fillStyle = '#7a4a00'; ctx.fillRect(27, -57, 3, 2);
  ctx.restore();
  if (isMe) {
    ctx.fillStyle = '#e63946';
    ctx.beginPath(); ctx.moveTo(x - 9, y - 128); ctx.lineTo(x + 9, y - 128); ctx.lineTo(x, y - 114); ctx.closePath(); ctx.fill();
  }
}
function drawBall(x, y, spin) {
  ctx.fillStyle = 'rgba(120,80,20,.25)';
  ctx.beginPath(); ctx.ellipse(x, 478, 18, 5, 0, 0, 7); ctx.fill();
  ctx.save(); ctx.translate(x, y); ctx.rotate(spin);
  ctx.fillStyle = '#fff'; ctx.strokeStyle = '#999'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(0, 0, 22, 0, 7); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = '#e63946'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(0, 0, 15, -0.4, 1.5); ctx.stroke();
  ctx.strokeStyle = '#3b7dd8';
  ctx.beginPath(); ctx.arc(0, 0, 15, Math.PI - 0.4, Math.PI + 1.5); ctx.stroke();
  ctx.restore();
}
function drawText(txt, y, size, color) {
  ctx.font = `800 ${size}px "PingFang TC","Microsoft JhengHei",sans-serif`;
  ctx.textAlign = 'center';
  ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(90,59,0,.85)';
  ctx.strokeText(txt, 480, y);
  ctx.fillStyle = color; ctx.fillText(txt, 480, y);
}

function frame(t) {
  drawBackground(t);
  if (state) {
    // 插值
    const L = 0.45;
    render.ball.x += (state.ball.x - render.ball.x) * L;
    render.ball.y += (state.ball.y - render.ball.y) * L;
    render.ball.spin = state.ball.spin;
    state.players.forEach((p, i) => {
      render.players[i].x += (p.x - render.players[i].x) * L;
      render.players[i].y += (p.y - render.players[i].y) * L;
    });
    drawNet();
    state.players.forEach((p, i) => drawMouse(render.players[i].x, render.players[i].y, p.face, p.dive, p.diveDir, p.air, p.moving, t, i === mySlot));
    drawBall(render.ball.x, render.ball.y, render.ball.spin);
    // 比分
    drawText(`${state.score[0]}  :  ${state.score[1]}`, 62, 52, '#fff');
    ctx.font = '700 17px sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#234';
    ctx.fillText(mode === 'single' ? '你' : '1P', 395, 88);
    ctx.fillText(mode === 'single' ? '電腦' : '2P', 565, 88);
    if (state.phase === 'waiting') drawText('等待朋友加入…', 240, 40, '#ffe45e');
    else if (state.phase === 'serve') drawText(state.server === mySlot ? '你的發球！按擊球' : '對方發球', 150, 30, '#fff');
    else if (state.phase === 'over') {
      const iWin = state.winner === mySlot;
      drawText(iWin ? '🎉 你贏了！' : '對方獲勝', 230, 56, '#ffe45e');
      drawText('按下方「再來一局」重打', 278, 24, '#fff');
    }
    if (state.paused) drawText('⏸ 暫停中', 240, 48, '#fff');
  } else {
    drawNet();
    drawMouse(240, 472, 1, false, 0, false, false, t, false);
    drawMouse(720, 472, -1, false, 0, false, false, t, false);
    drawBall(480, 200 + Math.sin(t / 300) * 14, t / 400);
    drawText('皮卡丘打排球', 130, 54, '#ffe45e');
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
