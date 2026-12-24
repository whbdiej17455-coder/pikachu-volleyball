'use strict';
const CFG = window.DHConfig, Engine = window.DHEngine, Sprites = window.DHSprites;
const $ = id => document.getElementById(id);
const cv = $('cv'), ctx = cv.getContext('2d');
ctx.imageSmoothingEnabled = false;
let myChar = CFG.sanitizeStyle(localStorage.getItem('dh_char') || CFG.defaultStyle);
const sheets = CFG.characters.map(c => Sprites.buildSheets(c, 2)); // 像素款 28x34，配色依席位
// 大頭小身體 sprite 預載（6 款 x 9 姿勢，128x128 朝右、腳底對齊底邊）
const bigImgs = {};
for (const st of CFG.styles) {
  if (st.id === 'pixel') continue;
  bigImgs[st.id] = {};
  for (const pose of ['idle', 'walk1', 'walk2', 'jump', 'power', 'dive', 'down', 'win', 'lose']) {
    const img = new Image();
    img.src = 'assets/chars/' + st.id + '/' + pose + '.png';
    bigImgs[st.id][pose] = img;
  }
}
function styleColor(charId, idx) {
  return charId === 'pixel' ? CFG.characters[idx % 6].main : CFG.styleOf(charId).main;
}
// 選人物卡片（大廳 + 房間準備畫面共用，選擇記 localStorage、房間內即時同步）
function buildCharPicker(elId) {
  const el = $(elId);
  CFG.styles.forEach(st => {
    const b = document.createElement('button');
    b.dataset.char = st.id;
    b.title = st.name;
    if (st.id === 'pixel') {
      const mini = document.createElement('canvas'); mini.width = 28; mini.height = 34;
      mini.getContext('2d').drawImage(sheets[0].idle[0], 0, 0);
      b.appendChild(mini);
    } else {
      const img = document.createElement('img');
      img.src = 'assets/chars/' + st.id + '/idle.png';
      img.alt = st.name;
      b.appendChild(img);
    }
    const cap = document.createElement('div');
    cap.textContent = st.icon + ' ' + st.name;
    b.appendChild(cap);
    b.onclick = () => selectChar(st.id);
    el.appendChild(b);
  });
}
function refreshCharPickers() {
  for (const elId of ['chars', 'roomChars'])
    [...$(elId).children].forEach(b => b.classList.toggle('sel', b.dataset.char === myChar));
}
function selectChar(id) {
  if (!CFG.isStyle(id)) return;
  myChar = id;
  localStorage.setItem('dh_char', id);
  refreshCharPickers();
  if (typeof ws !== 'undefined' && ws && typeof room !== 'undefined' && room && !room.started)
    wsSend({ type: 'char', char: id });
}
buildCharPicker('chars');
buildCharPicker('roomChars');
refreshCharPickers();
$('nick').value = localStorage.getItem('dh_nick') || '';

// ---------- 音效（WebAudio 合成，無外部素材） ----------
let AC = null, bgmTimer = null;
function beep(freq, dur, type, vol, slide) {
  if (!$('sndChk').checked) return;
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    const o = AC.createOscillator(), g = AC.createGain();
    o.type = type || 'square'; o.frequency.value = freq;
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, AC.currentTime + dur);
    g.gain.setValueAtTime(vol || 0.05, AC.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, AC.currentTime + dur);
    o.connect(g).connect(AC.destination); o.start(); o.stop(AC.currentTime + dur);
  } catch (e) {}
}
const SFX = {
  start: () => [523, 659, 784].forEach((f, i) => setTimeout(() => beep(f, .12), i * 90)),
  land: () => beep(180, .06, 'triangle', .04),
  heal: () => beep(880, .1, 'sine', .05, 1320),
  hurt: () => beep(220, .18, 'sawtooth', .06, 90),
  spring: () => beep(300, .2, 'square', .05, 900),
  crack: () => beep(140, .08, 'square', .04, 80),
  collapse: () => beep(120, .25, 'sawtooth', .05, 50),
  death: () => beep(400, .5, 'triangle', .07, 60),
  win: () => [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => beep(f, .16), i * 120)),
};
$('bgmChk').onchange = () => {
  if (bgmTimer) { clearInterval(bgmTimer); bgmTimer = null; }
  if ($('bgmChk').checked) {
    const notes = [262, 330, 392, 330, 294, 370, 440, 370];
    let i = 0;
    bgmTimer = setInterval(() => { const keep = $('sndChk').checked; $('sndChk').checked = true; beep(notes[i++ % notes.length], .22, 'triangle', .025); $('sndChk').checked = keep; }, 260);
  }
};

// ---------- 輸入 ----------
const keys = { left: false, right: false };
addEventListener('keydown', e => {
  if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keys.left = true;
  if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keys.right = true;
  if (['ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  if (e.key === 'Escape' && playing) togglePause();
});
addEventListener('keyup', e => {
  if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keys.left = false;
  if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keys.right = false;
});
function bindTouch(el, side) {
  const on = e => { e.preventDefault(); keys[side] = true; };
  const off = e => { e.preventDefault(); keys[side] = false; };
  el.addEventListener('pointerdown', on); el.addEventListener('pointerup', off);
  el.addEventListener('pointercancel', off); el.addEventListener('pointerleave', off);
}
bindTouch($('btnL'), 'left'); bindTouch($('btnR'), 'right');
cv.addEventListener('pointerdown', e => {
  const r = cv.getBoundingClientRect();
  keys[(e.clientX - r.left) < r.width / 2 ? 'left' : 'right'] = true;
});
['pointerup', 'pointercancel'].forEach(ev => cv.addEventListener(ev, () => { keys.left = keys.right = false; }));

// ---------- 遊戲狀態 ----------
let playing = false, paused = false, localGame = null, raf = null, lastTs = 0, acc = 0;
let snap = null, prevSnap = null, snapAt = 0, myIdx = 0, isMP = false, startWall = 0;
const TICK_MS = 1000 / CFG.tickHz;

function aiInput(game, pl) {
  const cx = pl.x + CFG.player.w / 2;
  const standing = game.platforms.find(p => p.id === pl.standing);
  if (standing && standing.type !== 'spike') {
    // 站穩：找下一層非刺平台，承諾一個方向走出邊緣往下
    let below = null, bd = 1e9;
    for (const p of game.platforms) if (p.y > standing.y + 10 && p.type !== 'spike' && p.y - standing.y < bd) { bd = p.y - standing.y; below = p; }
    if (!below) return { left: false, right: false };
    if (pl._aiPlat !== standing.id) {
      pl._aiPlat = standing.id;
      const bx = below.x + below.w / 2;
      pl._aiDir = Math.abs(bx - cx) < 20
        ? (cx - standing.x < standing.x + standing.w - cx ? -1 : 1)
        : (bx < cx ? -1 : 1);
    }
    // 接近邊緣時放慢，避免全速衝出後落點過衝
    const edgeDist = pl._aiDir < 0 ? cx - standing.x : standing.x + standing.w - cx;
    if (edgeDist < 34 && Math.abs(pl.vx) > 1.3) return { left: false, right: false };
    return { left: pl._aiDir < 0, right: pl._aiDir > 0 };
  }
  // 下墜中：預測落點，選最容易落上的非刺平台並修正水平位置
  let target = null, bestScore = 1e9;
  for (const p of game.platforms) {
    const dy = p.y - (pl.y + CFG.player.h);
    if (dy < 8) continue; // 排除剛離開的平台，避免回頭
    const t = Math.max(1, (-pl.vy + Math.sqrt(pl.vy * pl.vy + 2 * CFG.physics.gravity * Math.max(0, dy))) / CFG.physics.gravity);
    const predCx = cx + pl.vx * t;
    const miss = Math.max(0, Math.abs(predCx - (p.x + p.w / 2)) - p.w / 2);
    const score = miss * 3 + dy * 0.15 + (p.type === 'spike' ? 600 : 0);
    if (score < bestScore) { bestScore = score; target = p; }
  }
  if (!target) return { left: false, right: false };
  const tcx = target.x + target.w / 2;
  // 依落下剩餘時間決定目標水平速度，確保落點對準平台中心
  const dyT = Math.max(0, target.y - (pl.y + CFG.player.h));
  const tLand = Math.max(4, (-pl.vy + Math.sqrt(pl.vy * pl.vy + 2 * CFG.physics.gravity * dyT)) / CFG.physics.gravity);
  const wantVx = Math.max(-CFG.physics.maxMove, Math.min(CFG.physics.maxMove, (tcx - cx) / tLand));
  return { left: pl.vx > wantVx + 0.3, right: pl.vx < wantVx - 0.3 };
}

function startLocal() {
  const name = $('nick').value.trim() || '玩家1';
  localStorage.setItem('dh_nick', name);
  const aiCount = +$('aiSel').value;
  const players = [{ name, char: myChar }];
  // AI 隨機不同造型（不與玩家重複，彼此也不重複；不夠才重用）
  const pool = CFG.styles.map(s => s.id).filter(id => id !== myChar)
    .sort(() => Math.random() - 0.5);
  for (let i = 0; i < aiCount; i++) players.push({ name: 'AI' + (i + 1), char: pool[i % pool.length], ai: true });
  localGame = Engine.createGame({ players, maxFloor: $('modeSel').value === 'hundred' ? 100 : 0 });
  isMP = false; myIdx = 0; snap = null;
  beginPlay();
}
function beginPlay() {
  $('lobby').style.display = 'none'; $('roomBox').style.display = 'none';
  $('gameBox').style.display = 'block'; $('overlay').style.display = 'none';
  playing = true; paused = false; acc = 0; lastTs = performance.now(); startWall = Date.now();
  SFX.start();
  if (raf) cancelAnimationFrame(raf);
  raf = requestAnimationFrame(loop);
}
function loop(ts) {
  if (!playing) return;
  raf = requestAnimationFrame(loop);
  let dt = ts - lastTs; lastTs = ts;
  if (dt > 250) dt = 250;
  if (!paused && localGame) {
    acc += dt;
    while (acc >= TICK_MS - 0.001) { // epsilon 防 144Hz 浮點邊界差 1 tick
      acc -= TICK_MS;
      const inputs = localGame.players.map((pl, i) => (i === myIdx && !window.__demoAI) ? { left: keys.left, right: keys.right } : aiInput(localGame, pl));
      Engine.step(localGame, inputs);
      handleEvents(localGame.events.splice(0));
      if (localGame.over) { endLocal(); break; }
    }
    render(Engine.snapshot(localGame));
  } else if (isMP && snap) {
    wsSend({ type: 'input', left: keys.left, right: keys.right, seq: ++inputSeq });
    render(snap);
  }
}
function handleEvents(events) {
  for (const e of events) {
    if (e.type === 'land' && e.player === myIdx) SFX.land();
    if (e.type === 'heal' && e.player === myIdx) SFX.heal();
    if (e.type === 'hurt' && e.player === myIdx) SFX.hurt();
    if (e.type === 'spring' && e.player === myIdx) SFX.spring();
    if (e.type === 'crack') SFX.crack();
    if (e.type === 'collapse') SFX.collapse();
    if (e.type === 'death') SFX.death();
  }
}
function endLocal() {
  playing = false;
  const ranking = Engine.ranking(localGame);
  const me = ranking.find(r => r.idx === myIdx);
  const best = +localStorage.getItem('dh_best') || 0;
  const isRecord = me.floor > best;
  if (isRecord) localStorage.setItem('dh_best', me.floor);
  if (me.rank === 1 && ranking.length > 1) SFX.win();
  showResult(ranking, isRecord, () => startLocal());
}
function poseImgHtml(charId, action, idx) {
  // 結算姿勢圖：大頭款用 sprite、像素款用圖集 dataURL（勝利/失敗動作每款都有）
  if (charId === 'pixel')
    return `<img src="${sheets[idx % 6][action][0].toDataURL()}" style="width:26px;height:32px;image-rendering:pixelated;vertical-align:middle" alt="">`;
  const pose = (Sprites.BIG_POSES[action] || ['idle'])[0];
  return `<img src="assets/chars/${charId}/${pose}.png" style="width:34px;height:34px;object-fit:contain;vertical-align:middle" alt="">`;
}
function showResult(ranking, isRecord, againFn) {
  const cause = { fall: '掉出底部', spike: '尖刺平台', ceiling: '頂部尖刺', '': '存活' };
  $('overlayCard').innerHTML = `<h2 style="margin-top:0">🏁 結算</h2>
    ${isRecord ? '<p style="color:#fbbf24">🎉 打破個人紀錄！</p>' : ''}
    <table><tr><th>名次</th><th>玩家</th><th>樓層</th><th>生命</th><th>狀態</th></tr>
    ${ranking.map(r => `<tr><td>${r.rank}</td><td>${poseImgHtml(r.char, r.rank === 1 ? 'win' : 'lose', r.idx)} ${CFG.styleOf(r.char).icon} ${escapeHtml(r.name)}</td><td>B${r.floor}</td><td>${Math.max(0, r.hp)}</td><td>${r.alive ? '存活' : (cause[r.deathCause] || r.deathCause)}</td></tr>`).join('')}
    </table>
    <button id="btnAgain">再玩一次</button>
    <button id="btnBackLobby" class="secondary">返回大廳</button>`;
  $('overlay').style.display = 'flex';
  $('btnAgain').onclick = () => { $('overlay').style.display = 'none'; againFn(); };
  $('btnBackLobby').onclick = backToLobby;
}
function backToLobby() {
  playing = false; localGame = null; snap = null; isMP = false;
  $('overlay').style.display = 'none'; $('gameBox').style.display = 'none';
  $('roomBox').style.display = 'none'; $('lobby').style.display = 'block';
}
function togglePause() {
  if (isMP) { // 連線不暫停，只顯示選單提示
    $('overlayCard').innerHTML = `<h2 style="margin-top:0">選單</h2><p class="note">連線對局不會暫停。</p>
      <button id="btnResume">繼續遊戲</button><button id="btnBackLobby2" class="secondary">離開本局</button>`;
    $('overlay').style.display = 'flex';
    $('btnResume').onclick = () => $('overlay').style.display = 'none';
    $('btnBackLobby2').onclick = () => { wsSend({ type: 'leave' }); backToLobby(); };
    return;
  }
  paused = !paused;
  if (paused) {
    $('overlayCard').innerHTML = `<h2 style="margin-top:0">暫停</h2>
      <button id="btnResume">繼續遊戲</button>
      <button id="btnRestart" class="secondary">重新開始</button>
      <button id="btnBackLobby2" class="secondary">返回大廳</button>`;
    $('overlay').style.display = 'flex';
    $('btnResume').onclick = togglePause;
    $('btnRestart').onclick = () => { $('overlay').style.display = 'none'; startLocal(); };
    $('btnBackLobby2').onclick = backToLobby;
  } else $('overlay').style.display = 'none';
}
$('btnSingle').onclick = startLocal;
$('btnQuit').onclick = () => { if (isMP) wsSend({ type: 'leave' }); backToLobby(); };
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// ---------- 渲染 ----------
function drawPlatform(p, tick) {
  const x = Math.round(p.x), y = Math.round(p.y), w = p.w, h = CFG.platform.h;
  const px = (xx, yy, ww, hh, col) => { ctx.fillStyle = col; ctx.fillRect(xx, yy, ww, hh); };
  if (p.type === 'normal') {
    px(x, y, w, h, '#8b5a2b'); px(x, y, w, 4, '#c98a4b'); px(x, y + h - 3, w, 3, '#5f3c1a');
    for (let i = 8; i < w - 4; i += 16) px(x + i, y + 5, 2, 4, '#5f3c1a');
  } else if (p.type === 'spike') {
    px(x, y + 6, w, 6, '#475569'); px(x, y + 6, w, 2, '#64748b');
    ctx.fillStyle = '#e2e8f0';
    for (let i = 0; i + 8 <= w; i += 8) {
      ctx.beginPath(); ctx.moveTo(x + i, y + 7); ctx.lineTo(x + i + 4, y - 4); ctx.lineTo(x + i + 8, y + 7); ctx.fill();
    }
  } else if (p.type === 'fragile') {
    px(x, y, w, h, '#a8a29e'); px(x, y, w, 4, '#d6d3d1'); px(x, y + h - 3, w, 3, '#78716c');
    const crackStage = p.state === 'cracking' ? (p.timer > 16 ? 1 : p.timer > 8 ? 2 : 3) : 0;
    ctx.strokeStyle = '#44403c'; ctx.lineWidth = 1;
    for (let s = 0; s < crackStage; s++) {
      ctx.beginPath();
      const cx0 = x + w * (0.25 + s * 0.25);
      ctx.moveTo(cx0, y); ctx.lineTo(cx0 + 4, y + 4); ctx.lineTo(cx0 - 3, y + 8); ctx.lineTo(cx0 + 2, y + h);
      ctx.stroke();
    }
    if (p.state === 'cracking' && p.timer <= 8) px(x, y, w, 2, '#ef4444');
  } else if (p.type === 'spring') {
    px(x, y + 2, w, 5, '#dc2626'); px(x, y + 2, w, 2, '#fca5a5');
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2; ctx.beginPath();
    for (let i = 0; i <= 4; i++) ctx.lineTo(x + 6 + i * (w - 12) / 4, y + 7 + (i % 2 ? 3 : 0));
    ctx.stroke();
    px(x + 2, y + h - 2, w - 4, 2, '#475569');
  } else { // conveyor
    px(x, y, w, h, '#155e75'); px(x, y, w, 3, '#22d3ee'); px(x, y + h - 3, w, 3, '#0e7490');
    const dir = p.type === 'convL' ? -1 : 1;
    const off = ((tick * 1.25 * dir) % 16 + 16) % 16;
    ctx.fillStyle = '#a5f3fc';
    for (let i = -16; i < w; i += 16) {
      const ax = x + i + off;
      ctx.beginPath();
      if (dir > 0) { ctx.moveTo(ax, y + 4); ctx.lineTo(ax + 6, y + 7); ctx.lineTo(ax, y + 10); }
      else { ctx.moveTo(ax + 6, y + 4); ctx.lineTo(ax, y + 7); ctx.lineTo(ax + 6, y + 10); }
      ctx.fill();
    }
  }
}
function playerAction(p, tick) {
  if (!p.alive) return 'death';
  if (p.hurtFlash > 8) return 'hurt';
  if (p.healFlash > 8) return 'heal';
  if (p.standing == null) return p.vy < -3 ? 'bounce' : 'fall';
  if (tick - p.landTick < 7) return 'land';
  const sp = Math.abs(p.vx);
  if (sp > 2.1) return 'run';
  if (sp > 0.25) return 'walk';
  return 'idle';
}
function render(s) {
  const W = CFG.world.w, H = CFG.world.h, WALL = CFG.world.wall;
  // 背景：地下通道磚牆
  ctx.fillStyle = '#10182e'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#16213a';
  const scrollOff = (s.tick * 1) % 32;
  for (let y = -32 + scrollOff; y < H; y += 32) for (let x = WALL; x < W - WALL; x += 32) ctx.fillRect(x + 1, y + 1, 30, 30);
  // 左右牆
  for (const wx of [0, W - WALL]) {
    ctx.fillStyle = '#334155'; ctx.fillRect(wx, 0, WALL, H);
    ctx.fillStyle = '#475569';
    for (let y = -16 + ((s.tick) % 16); y < H; y += 16) ctx.fillRect(wx + 2, y, WALL - 4, 2);
  }
  // 頂部尖刺
  ctx.fillStyle = '#1e293b'; ctx.fillRect(0, 0, W, 14);
  ctx.fillStyle = '#e2e8f0';
  for (let x = WALL; x + 12 <= W - WALL; x += 12) {
    ctx.beginPath(); ctx.moveTo(x, 14); ctx.lineTo(x + 6, CFG.world.ceilingH); ctx.lineTo(x + 12, 14); ctx.fill();
  }
  ctx.fillStyle = 'rgba(148,163,184,.35)'; ctx.font = '11px system-ui'; ctx.textAlign = 'left';
  const floorOff = (s.tick * 0) ; // 深度標記隨樓層捲動由平台相對位置呈現
  ctx.fillText('B' + s.floor, WALL + 6, CFG.world.ceilingH + 16);
  for (const p of s.platforms) drawPlatform(p, s.tick);
  // 玩家
  for (const p of s.players) {
    if (!p.alive && s.tick - (p.deathTick || p.landTick || 0) > 600) continue;
    const action = playerAction(p, s.tick);
    const fps = action === 'run' ? 14 : action === 'walk' ? 9 : 6;
    const feetY = p.y + CFG.player.h; // 腳底基準與碰撞盒一致（造型不影響物理）
    let DW, DH, dy;
    if (p.invincible > 0 && p.alive && Math.floor(s.tick / 4) % 2 === 0) ctx.globalAlpha = 0.35;
    if (p.char === 'pixel') {
      const frames = sheets[p.idx % 6][action]; // 像素配色依席位 1P~6P
      const frame = frames[Math.floor(s.tick / (60 / fps)) % frames.length];
      DW = 34; DH = 41; dy = Math.round(feetY - DH);
      const dx = Math.round(p.x + CFG.player.w / 2 - DW / 2);
      ctx.save();
      if (p.dir < 0) { ctx.translate(dx + DW, dy); ctx.scale(-1, 1); ctx.drawImage(frame, 0, 0, DW, DH); }
      else ctx.drawImage(frame, dx, dy, DW, DH);
      ctx.restore();
    } else {
      // 大頭小身體：排球姿勢對應下樓梯動作 + 特效調整（落下速度線/受傷紅閃震動/回復閃光/落地壓縮/奔跑前傾）
      const poses = Sprites.BIG_POSES[action] || ['idle'];
      const img = bigImgs[p.char] && bigImgs[p.char][poses[Math.floor(s.tick / (60 / fps)) % poses.length]];
      DW = 54; DH = 54;
      let squash = 1;
      if (action === 'land') squash = 0.86;
      if (action === 'bounce') squash = 1.06;
      DH = Math.round(DH * squash); dy = Math.round(feetY - DH);
      let dx = Math.round(p.x + CFG.player.w / 2 - DW / 2);
      if (action === 'hurt') dx += (s.tick % 2 ? 1 : -1); // 受傷震動
      if (img && img.complete && img.naturalWidth) {
        ctx.save();
        ctx.translate(dx + DW / 2, dy + DH);
        if (action === 'run') ctx.rotate(0.08 * p.dir); // 奔跑前傾
        if (action === 'fall') ctx.rotate(-0.06 * p.dir);
        if (p.dir < 0) ctx.scale(-1, 1);
        ctx.drawImage(img, -DW / 2, -DH, DW, DH);
        ctx.restore();
        if (action === 'hurt') { // 紅閃
          ctx.save(); ctx.globalAlpha = 0.28; ctx.fillStyle = '#ef4444';
          ctx.beginPath(); ctx.arc(p.x + CFG.player.w / 2, feetY - 22, 20, 0, 7); ctx.fill(); ctx.restore();
        }
        if (action === 'fall' && p.vy > 4) { // 下墜速度線
          ctx.save(); ctx.strokeStyle = 'rgba(226,232,240,.5)'; ctx.lineWidth = 1;
          for (let i = -1; i <= 1; i++) {
            const lx = p.x + CFG.player.w / 2 + i * 12;
            ctx.beginPath(); ctx.moveTo(lx, dy - 2); ctx.lineTo(lx, dy - 12); ctx.stroke();
          }
          ctx.restore();
        }
        if (action === 'heal') { // 回復閃光 +1
          ctx.save(); ctx.fillStyle = '#4ade80'; ctx.font = 'bold 12px system-ui'; ctx.textAlign = 'center';
          ctx.fillText('+1', p.x + CFG.player.w / 2, dy - 4 - (16 - p.healFlash) * 0.5);
          ctx.fillStyle = '#fef08a';
          for (let i = 0; i < 3; i++) ctx.fillRect(p.x + 2 + i * 9, dy + 6 + ((s.tick + i * 5) % 10), 2, 2);
          ctx.restore();
        }
      }
    }
    ctx.globalAlpha = 1;
    // 編號+暱稱
    ctx.font = 'bold 10px system-ui'; ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,.55)';
    const label = (p.idx + 1) + 'P ' + p.name;
    ctx.fillRect(p.x + CFG.player.w / 2 - ctx.measureText(label).width / 2 - 3, dy - 14, ctx.measureText(label).width + 6, 12);
    ctx.fillStyle = p.idx === myIdx ? '#fbbf24' : '#e2e8f0';
    ctx.fillText(label, p.x + CFG.player.w / 2, dy - 4);
    if (p.idx === myIdx && p.alive) { ctx.fillStyle = '#fbbf24'; ctx.beginPath(); ctx.moveTo(p.x + 8, dy - 20); ctx.lineTo(p.x + 16, dy - 20); ctx.lineTo(p.x + 12, dy - 15); ctx.fill(); }
  }
  // HUD
  $('hudFloor').textContent = 'B' + s.floor + ' 層';
  const sec = Math.floor((Date.now() - startWall) / 1000);
  $('hudTime').textContent = String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
  $('hudAlive').textContent = '存活 ' + s.players.filter(p => p.alive).length + '/' + s.players.length;
  $('playersHud').innerHTML = s.players.map(p =>
    `<div class="ph" style="border-left:4px solid ${styleColor(p.char, p.idx)}">${CFG.styleOf(p.char).icon} ${p.idx + 1}P ${escapeHtml(p.name)} ${p.alive ? '❤️' + Math.max(0, p.hp) + '/12' : '💀 B' + p.bestFloor}</div>`).join('');
}

// ---------- 多人連線 ----------
let ws = null, room = null, myId = null, inputSeq = 0, pingMs = null;
function wsSend(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }
function connectWS(cb) {
  if (ws && ws.readyState === 1) return cb();
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.onopen = cb;
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.type === 'joined') {
      myId = m.you; room = m.room;
      localStorage.setItem('dh_token_' + room.code, m.token);
      showRoom();
    } else if (m.type === 'room') { room = m.room; showRoom(); }
    else if (m.type === 'started') {
      room = m.room; isMP = true; localGame = null;
      myIdx = room.players.findIndex(p => p.id === myId);
      beginPlay();
    } else if (m.type === 'snapshot') {
      prevSnap = snap; snap = m.snap; snapAt = performance.now();
      handleEvents(snap.events || []);
      if (snap.over) { /* result 隨後到 */ }
    } else if (m.type === 'result') {
      playing = false; room = m.room;
      showResult(m.ranking, false, () => { $('overlay').style.display = 'none'; showRoom(); });
    } else if (m.type === 'pong') {
      pingMs = Date.now() - m.t;
      $('hudPing').textContent = 'Ping ' + pingMs + 'ms';
    } else if (m.type === 'error') {
      $('lobbyMsg').textContent = m.message; $('roomMsg').textContent = m.message;
    }
  };
  ws.onclose = () => { if (playing && isMP) $('hudPing').textContent = '連線中斷，嘗試重連…'; };
  setInterval(() => wsSend({ type: 'ping', t: Date.now() }), 2000);
}
function showRoom() {
  if (!room) return;
  $('lobby').style.display = 'none'; $('gameBox').style.display = 'none';
  $('roomBox').style.display = 'block';
  $('roomCode').textContent = room.code;
  $('roomLink').textContent = '邀請連結：' + location.origin + '/?room=' + room.code;
  $('seats').innerHTML = Array.from({ length: 6 }, (_, i) => {
    const p = room.players[i];
    return p
      ? `<div class="seat"><span>${i + 1}P ${CFG.styleOf(p.char).icon} ${escapeHtml(p.name)}（${CFG.styleOf(p.char).name}）${p.isHost ? ' 👑房主' : ''}${p.id === myId ? '（你）' : ''}${p.connected ? '' : '（斷線）'}</span><span>${p.ready ? '✅ 已準備' : '⏳ 未準備'}</span></div>`
      : `<div class="seat" style="color:#64748b"><span>${i + 1}P 空位</span><span></span></div>`;
  }).join('');
  const meSeat = room.players.find(p => p.id === myId);
  if (meSeat && CFG.isStyle(meSeat.char) && meSeat.char !== myChar) { myChar = meSeat.char; refreshCharPickers(); }
  const me = room.players.find(p => p.id === myId);
  $('btnReady').textContent = me && me.ready ? '取消準備' : '準備好了';
  $('btnStart').style.display = room.hostId === myId ? 'block' : 'none';
  $('btnStart').disabled = room.players.length < 1;
}
$('btnCreate').onclick = () => {
  const name = $('nick').value.trim() || '玩家1';
  localStorage.setItem('dh_nick', name);
  connectWS(() => wsSend({ type: 'create', name, char: myChar, mode: $('modeSel').value }));
};
$('btnJoin').onclick = () => {
  const code = $('joinCode').value.trim().toUpperCase();
  if (code.length !== 6) { $('lobbyMsg').textContent = '請輸入 6 位房間代碼'; return; }
  const name = $('nick').value.trim() || '玩家';
  connectWS(() => wsSend({ type: 'join', code, name, char: myChar, token: localStorage.getItem('dh_token_' + code) || undefined }));
};
$('btnReady').onclick = () => {
  const me = room && room.players.find(p => p.id === myId);
  wsSend({ type: 'ready', ready: !(me && me.ready) });
};
$('btnStart').onclick = () => wsSend({ type: 'start' });
$('btnLeaveRoom').onclick = () => { wsSend({ type: 'leave' }); room = null; backToLobby(); };

// 邀請連結 ?room=CODE 自動填入；?demo=1 自動開 AI 局（截圖/展示）；?autotest=1 頁內自動測試
const params = new URLSearchParams(location.search);
if (params.get('room')) $('joinCode').value = params.get('room').toUpperCase();
if (params.get('char') && CFG.isStyle(params.get('char'))) selectChar(params.get('char'));
if (params.get('demo')) { $('aiSel').value = '3'; $('nick').value = '國老大'; window.__demoAI = true; startLocal(); }
// 除錯/截圖測試掛鉤（私人站）：讀取本機對局、觸發死亡與結算以驗證動作
window.DHDebug = {
  game: () => localGame,
  myChar: () => myChar,
  killPlayer: i => { if (localGame && localGame.players[i]) { const p = localGame.players[i]; p.alive = false; p.hp = 0; p.deathTick = localGame.tick; p.deathCause = 'spike'; p.standing = null; } },
  endGame: () => { if (localGame) { localGame.players.forEach((p, i) => { if (i !== myIdx && p.alive) { p.alive = false; p.hp = 0; p.deathTick = localGame.tick; p.deathCause = 'fall'; } }); localGame.over = true; endLocal(); } },
};
if (params.get('autotest')) {
  const out = [];
  try {
    const g = Engine.createGame({ seed: 42, players: [{ name: '測試', char: 'banana' }] });
    for (let t = 0; t < 600; t++) Engine.step(g, [aiInput(g, g.players[0])]);
    out.push('engine600ticks floor=' + g.floor + ' alive=' + g.players[0].alive + ' hp=' + g.players[0].hp);
    out.push('sprites actions=' + Sprites.ACTIONS.length + ' styles=' + CFG.styles.length + ' char=' + g.players[0].char);
    out.push('AUTOTEST PASS');
  } catch (e) { out.push('AUTOTEST FAIL ' + e.message); }
  $('autotest-result').textContent = out.join(' | ');
  document.title = out[out.length - 1];
}
