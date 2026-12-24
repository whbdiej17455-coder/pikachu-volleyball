'use strict';
/* V3 client: local modes run shared/engine.js with fixed-timestep accumulator;
   online mode is server-authoritative, client sends inputs + interpolates. */
const { Game } = window.PikaEngine;
const { drawScene, drawMenu } = window.PikaRender;
const Net = window.PikaNet;
const $ = id => document.getElementById(id);
const canvas = $('game'), ctx = canvas.getContext('2d');
ctx.imageSmoothingEnabled = true;
const factoryBg = new Image(); factoryBg.src = '/public/assets/factory-bg.webp';
function bgOpts(o) { return Object.assign(o || {}, { background: settings.background, bgImage: factoryBg }); }

const settings = Object.assign({
  winScore: 15, fps: 25, ai: 'normal', side: 0,
  music: true, sfx: true, volMusic: 35, volSfx: 70,
  touchSize: 72, touchOpacity: 45, nick: '', background: 'factory', stickVertical: true,
  keys: { p1Left:'KeyD', p1Right:'KeyG', p1Up:'KeyR', p1Down:'KeyV', p1Power:'KeyZ', p1DownRight:'KeyF',
          p2Left:'ArrowLeft', p2Right:'ArrowRight', p2Up:'ArrowUp', p2Down:'ArrowDown', p2Power:'Enter' },
}, JSON.parse(localStorage.getItem('pikaV3') || '{}'));
function saveSettings() { localStorage.setItem('pikaV3', JSON.stringify(settings)); }
/* V3.8: factory tanker photo is the default background; migrate existing users once (YouTube/beach still selectable in settings) */
if (!settings.bgV38) { settings.background = 'factory'; settings.bgV37 = true; settings.bgV38 = true; saveSettings(); }

/* ---------- audio: WebAudio synthesis only ---------- */
let AC = null, musicTimer = null, musicStep = 0;
function audio() {
  if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)();
  if (AC.state === 'suspended') AC.resume();
  return AC;
}
function tone(freq, dur, type, vol, slideTo, delay) {
  if (!settings.sfx && type !== 'music') return;
  const ac = audio(), t = ac.currentTime + (delay || 0);
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type === 'music' ? 'square' : (type || 'square');
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  const v = (type === 'music' ? settings.volMusic : settings.volSfx) / 100 * (vol || 0.2);
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol, freq) {
  if (!settings.sfx) return;
  const ac = audio(), n = Math.floor(ac.sampleRate * dur);
  const buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = ac.createBufferSource(); src.buffer = buf;
  const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq || 900;
  const g = ac.createGain(); g.gain.value = settings.volSfx / 100 * vol;
  src.connect(f).connect(g).connect(ac.destination); src.start();
}
const sfx = {
  jump() { tone(880, .12, 'square', .12, 1320); tone(1320, .1, 'square', .1, 1760, .07); },
  dive() { tone(740, .14, 'square', .12, 1180); },
  pika() { tone(1046, .09, 'square', .14); tone(1318, .09, 'square', .14, null, .08); tone(1568, .14, 'square', .14, null, .16); },
  powerHit() { noise(.18, .5, 1400); tone(160, .2, 'sine', .5, 60); },
  hit() { tone(520, .06, 'triangle', .12, 380); },
  ground() { noise(.22, .45, 500); tone(110, .25, 'sine', .45, 55); },
  score() { [784, 988, 1175].forEach((f, i) => tone(f, .14, 'square', .14, null, i * .1)); },
  win() { [523, 659, 784, 1046, 784, 1046].forEach((f, i) => tone(f, .2, 'square', .15, null, i * .14)); },
  menu() { tone(1175, .07, 'square', .1); },
  confirm() { tone(784, .1, 'square', .14); tone(1175, .16, 'square', .14, null, .09); },
  pipi() { tone(1568, .1, 'square', .13); tone(1568, .1, 'square', .13, null, .13); tone(2093, .2, 'square', .13, null, .26); },
};
// original chiptune loop (not the original BGM)
const MELODY = [523,0,659,784, 0,659,784,880, 784,659,587,659, 523,0,0,0,
                587,0,698,880, 0,784,659,587, 523,587,659,0, 784,0,0,0];
const BASS = [131,0,196,0, 147,0,220,0, 131,0,196,0, 175,0,147,0];
function startMusic() {
  stopMusic();
  if (!settings.music) return;
  musicTimer = setInterval(() => {
    if (!settings.music) return;
    const m = MELODY[musicStep % MELODY.length];
    const b = BASS[musicStep % BASS.length];
    if (m) tone(m, .16, 'music', .16);
    if (b && musicStep % 2 === 0) tone(b, .2, 'music', .2);
    musicStep++;
  }, 170);
}
function stopMusic() { if (musicTimer) clearInterval(musicTimer); musicTimer = null; }

/* ---------- clouds (visual only, separate RNG so sync unaffected) ---------- */
const clouds = Array.from({ length: 10 }, (_, i) => ({
  x: (i * 97) % 460 - 40, y: 52 + (i * 37) % 96, v: 0.25 + (i % 3) * 0.18, size: (i * 7) % 18,
}));
function stepClouds() {
  clouds.forEach(c => { c.x += c.v; if (c.x > 440) { c.x = -70; c.y = Math.random() * 145; } });
}

/* ---------- input ---------- */
const held = new Set();
let powerPulse = [0, 0, 0, 0];
let capturingKey = null;
const KEY_LABELS = { p1Left:'1P左', p1Right:'1P右', p1Up:'1P跳', p1Down:'1P下', p1Power:'1P殺/撲', p1DownRight:'1P下+右',
                     p2Left:'2P左', p2Right:'2P右', p2Up:'2P跳', p2Down:'2P下', p2Power:'2P殺/撲' };
function renderKeyBinds() {
  $('keyBinds').innerHTML = '<span>自訂按鍵：</span>' + Object.keys(KEY_LABELS).map(k =>
    `<button class="ghost" data-key="${k}" style="padding:6px 9px;font-size:13px">${KEY_LABELS[k]} ${settings.keys[k].replace('Key','').replace('Arrow','')}</button>`).join('');
  document.querySelectorAll('[data-key]').forEach(b => b.onclick = () => {
    capturingKey = b.dataset.key; setStatus('請按下「' + KEY_LABELS[capturingKey] + '」的新按鍵…');
  });
}
const touchHeld = new Set();
function localInput(side) {
  const k = settings.keys, p = side === 0 ? 'p1' : 'p2';
  let x = 0, y = 0;
  // left priority / up priority (original)
  if (held.has(k[p + 'Left'])) x = -1; else if (held.has(k[p + 'Right'])) x = 1;
  if (held.has(k[p + 'Up'])) y = -1; else if (held.has(k[p + 'Down'])) y = 1;
  if (side === 0 && held.has(k.p1DownRight)) { y = 1; if (x === 0) x = 1; }
  // touch controls drive the human side in ai/practice/online, P1 in local
  const touchSide = mode === 'local' ? 0 : (mode === 'online' ? online.side : settings.side);
  if (side === touchSide) {
    if (touchHeld.has('left')) x = -1; else if (touchHeld.has('right')) x = 1;
    if (touchHeld.has('jump') || touchHeld.has('stickJump')) y = -1;
    else if (touchHeld.has('down') || touchHeld.has('stickDown')) y = 1;
  }
  const inp = { x, y, p: powerPulse[side] ? 1 : 0 };
  return inp;
}
window.addEventListener('keydown', e => {
  if (capturingKey) {
    settings.keys[capturingKey] = e.code; capturingKey = null;
    saveSettings(); renderKeyBinds(); setStatus('按鍵已更新'); e.preventDefault(); return;
  }
  if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Space'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  held.add(e.code);
  audio();
  if (e.code === settings.keys.p1Power) powerPulse[0] = 1;
  if (e.code === settings.keys.p2Power) powerPulse[1] = 1;
  if (mode === 'menu' && !anyDialogOpen()) menuKey(e.code);
  if (mode === 'online' && (e.code === settings.keys.p1Power || e.code === settings.keys.p2Power)) sendOnlinePower();
});
window.addEventListener('keyup', e => held.delete(e.code));
window.addEventListener('blur', () => held.clear());

/* touch */
let touchOn = matchMedia('(pointer:coarse)').matches;
function applyTouchStyle() {
  refreshTouchVisibility();
  const big = Math.max(84, settings.touchSize + 18); // right buttons big & easy
  document.querySelectorAll('.tbtn').forEach(b => {
    b.style.width = b.style.height = big + 'px';
    b.style.opacity = settings.touchOpacity / 100 + 0.2;
    b.style.fontSize = Math.max(18, big * 0.28) + 'px';
  });
  const stick = $('stick'), knob = $('stickKnob');
  const base = Math.max(120, settings.touchSize + 52);
  stick.style.width = stick.style.height = base + 'px';
  stick.style.opacity = settings.touchOpacity / 100 + 0.25;
  knob.style.width = knob.style.height = Math.round(base * 0.46) + 'px';
  knob.style.marginLeft = knob.style.marginTop = (-Math.round(base * 0.23)) + 'px';
  knob.style.fontSize = Math.max(14, base * 0.14) + 'px';
  // V3.6: stick up = jump, so the right side only needs the power button;
  // turning stick-vertical off brings the jump button back.
  const jumpBtn = document.querySelector('.tbtn[data-t="jump"]');
  if (jumpBtn) jumpBtn.style.display = settings.stickVertical ? 'none' : 'flex';
  knob.textContent = settings.stickVertical ? '✥' : '◀▶';
  $('stickHint').textContent = settings.stickVertical ? '上拖跳・左右移・下拖下' : '拖移移動';
}
/* virtual joystick (V3.6): left/right drag = move, up drag = jump,
   down drag = down (crouch / downward spike direction); right side keeps
   the power (spike/dive) button. Stick-vertical can be turned off in
   settings, which restores the separate jump button. */
// [stickDirs]
function stickDirs(dx, dy, vertical) {
  const dirs = [];
  if (dx < -14) dirs.push('left'); else if (dx > 14) dirs.push('right');
  if (vertical) {
    if (dy < -30) dirs.push('stickJump');
    else if (dy > 30) dirs.push('stickDown');
  }
  return dirs;
}
// [/stickDirs]
(function initStick() {
  const stick = $('stick'), knob = $('stickKnob');
  let pid = null, cx = 0, cy = 0;
  const setDir = (dx, dy) => {
    ['left', 'right', 'stickJump', 'stickDown'].forEach(d => touchHeld.delete(d));
    stickDirs(dx, dy, settings.stickVertical).forEach(d => touchHeld.add(d));
    const max = 36, m = Math.hypot(dx, dy) || 1, k = Math.min(1, max / m);
    knob.style.transform = 'translate(' + dx * k + 'px,' + dy * k + 'px)';
  };
  const end = e => {
    if (pid !== e.pointerId) return;
    pid = null; setDir(0, 0);
    knob.style.transform = 'translate(0,0)';
  };
  stick.addEventListener('pointerdown', e => {
    e.preventDefault(); audio();
    pid = e.pointerId;
    const r = stick.getBoundingClientRect();
    cx = r.left + r.width / 2; cy = r.top + r.height / 2;
    stick.setPointerCapture(pid);
    setDir(e.clientX - cx, e.clientY - cy);
  });
  stick.addEventListener('pointermove', e => {
    if (pid !== e.pointerId) return;
    e.preventDefault();
    setDir(e.clientX - cx, e.clientY - cy);
  });
  stick.addEventListener('pointerup', end);
  stick.addEventListener('pointercancel', end);
  stick.addEventListener('contextmenu', e => e.preventDefault());
})();
document.querySelectorAll('.tbtn').forEach(b => {
  const name = b.dataset.t;
  const down = e => {
    e.preventDefault(); audio();
    touchHeld.add(name);
    if (name === 'power') {
      const side = mode === 'local' ? 0 : (mode === 'online' ? online.side : settings.side);
      powerPulse[side] = 1;
      if (mode === 'online') sendOnlinePower();
    }
  };
  const up = e => { e.preventDefault(); touchHeld.delete(name); };
  b.addEventListener('pointerdown', down);
  b.addEventListener('pointerup', up);
  b.addEventListener('pointercancel', up);
  b.addEventListener('pointerleave', up);
  b.addEventListener('contextmenu', e => e.preventDefault());
});
document.addEventListener('touchmove', e => {
  if (document.body.classList.contains('fs') || e.target.closest('#touch,#stage')) e.preventDefault();
}, { passive: false });
document.addEventListener('gesturestart', e => e.preventDefault());

/* ---------- game state ---------- */
let mode = 'menu';           // menu|ai|local|practice|aivai|replay|online
let game = null, prevSnap = null, curSnap = null, paused = false;
let menuSel = 0, menuIdle = 0, tick = 0;
let replay = null, recording = null, lastLocalMode = 'ai';
const MENU_ITEMS = ['單人打電腦', '同機雙人', '好友連線', '快速配對', '4人 PK', '練習模式', 'AI 對 AI 觀戰', '設定'];
const MENU_MODES = ['ai', 'local', 'online-create', 'quick', 'pk4', 'practice', 'aivai', 'settings'];

function setStatus(s) { $('status').textContent = s; }
/* V4.1 single-dialog manager + anti-double-open locks.
   Exactly one dialog/overlay open at a time; opening one closes the rest.
   navStack remembers where "back" should return to. */
const DIALOGS = ['modeDialog','onlineDrawer','settingsDrawer','noticeDrawer','joinDialog','pauseOverlay','endOverlay'];
let navStack = [];
let actionLockUntil = 0, pendingOnline = null;
function anyDialogOpen() { return DIALOGS.some(id => $(id) && $(id).classList.contains('open')); }
function closeAllDialogs(except) {
  DIALOGS.forEach(id => { if (id !== except && $(id)) $(id).classList.remove('open'); });
  if (!except) maybeResumeAfterDialog();
}
let dialogPausedGame = false;
function openDialog(id, backTo) {
  if (backTo !== undefined) navStack.push(backTo);
  closeAllDialogs(id);
  $(id).classList.add('open');
  // V4.1 modal: background match pauses while any dialog is open
  if (mode !== 'menu' && mode !== 'online' && game && !paused && id !== 'endOverlay') {
    dialogPausedGame = true; paused = true;
  } else if (mode === 'online' && online.roomState === 'playing' && !online.spectator && !paused && id !== 'endOverlay') {
    dialogPausedGame = true; setPausedUI(true);
  }
  try { history.pushState({ pikaDialog: id }, ''); } catch (e) {}
}
function maybeResumeAfterDialog() {
  if (!dialogPausedGame || anyDialogOpen()) return;
  dialogPausedGame = false;
  if (mode === 'online') setPausedUI(false); else paused = false;
}
function closeDialog(id) { if ($(id)) $(id).classList.remove('open'); maybeResumeAfterDialog(); }
function goBack(fromId) {
  closeDialog(fromId);
  const back = navStack.pop();
  if (back === 'mode') openDialog('modeDialog');
  else if (back === 'online') openDialog('onlineDrawer');
  else if (back === 'settings') openDialog('settingsDrawer');
  else if (back === 'pause') openPauseMenu();
  else if (back === 'join') openJoinDialog(false);
  // null/undefined = home, nothing opens
}
function lockAction(ms) {
  const now = Date.now();
  if (now < actionLockUntil) return false;
  actionLockUntil = now + (ms || 600);
  return true;
}
function setBodyState() {
  const inGame = mode !== 'menu';
  document.body.classList.toggle('in-game', inGame);
  document.body.classList.toggle('home', !inGame);
  if (!inGame) document.body.classList.remove('lobby');
  refreshTouchVisibility();
}
function refreshTouchVisibility() {
  const show = touchOn && mode !== 'menu' && online.roomState !== 'lobby' && !online.spectator && mode !== 'aivai' && mode !== 'replay';
  $('touch').className = show ? 'on' : '';
}
function showEnd(title, sub, rematchText) {
  $('endTitle').textContent = title; $('endSub').textContent = sub || '';
  $('btnEndRematch').textContent = rematchText || '🔄 再來一局';
  $('btnEndRematch').disabled = false;
  openDialog('endOverlay');
}
function hideEnd() { closeDialog('endOverlay'); }
/* V3.9: 4P court is 576 wide (canvas + stage aspect follow), 2P 432 */
function setCourtW(w) {
  w = w === 576 ? 576 : 432;
  if (canvas.width !== w) canvas.width = w;
  document.getElementById('stage').style.setProperty('--courtW', w);
}
function setHud() {
  const names = { menu:'選單', ai:'單人打電腦', local:'同機雙人', pk4:'4人 PK', practice:'練習', aivai:'AI 對 AI', replay:'回放', online:'連線對戰' };
  $('hudMode').textContent = names[mode] || mode;
  if (curSnap) $('hudScore').textContent = curSnap.scores[0] + ' - ' + curSnap.scores[1];
}
function startLocal(m) {
  if (!lockAction(500)) return; // V4.1 double-click / double-open guard
  closeAllDialogs(); navStack = []; hideReady(); hideEnd();
  mode = m; setBodyState(); lastLocalMode = m; paused = false; menuIdle = 0; closePauseMenu();
  const is4 = m === 'pk4'; setCourtW(is4 ? 576 : 432);
  const ai = is4 ? [null, settings.ai, settings.ai, settings.ai] : [null, null];
  if (m === 'ai' || m === 'practice') ai[1 - settings.side] = settings.ai;
  if (m === 'aivai') { ai[0] = settings.ai; ai[1] = settings.ai; }
  const seed = (Math.random() * 2 ** 31) >>> 0;
  game = new Game({ winScore: m === 'practice' ? 999 : settings.winScore, fps: settings.fps,
                    playerCount: is4 ? 4 : 2,
                    practice: m === 'practice', ai, seed, server: m === 'ai' ? 1 - settings.side : 0 });
  recording = (m === 'ai' || m === 'local' || m === 'practice')
    ? { seed, winScore: game.winScore, fps: settings.fps, practice: game.practice, ai, inputs: [] } : null;
  prevSnap = curSnap = game.snapshot();
  startMusic(); sfx.confirm(); setHud();
  setStatus(m === 'practice' ? '練習模式：觸地不計分，盡量把球打過網！' : m === 'pk4' ? '4人 PK：你＋隊友電腦 vs 兩名電腦，紅色箭頭是你' : '比賽開始！READY 後發球自動落下');
}
function stopToMenu() {
  closeAllDialogs(); navStack = []; hideEnd();
  mode = 'menu'; setBodyState(); game = null; curSnap = null; menuIdle = 0; setCourtW(432);
  stopMusic(); setHud(); setStatus('');
}
function menuKey(code) {
  if (code === 'ArrowUp' || code === settings.keys.p1Up) { menuSel = (menuSel + MENU_ITEMS.length - 1) % MENU_ITEMS.length; sfx.menu(); }
  else if (code === 'ArrowDown' || code === settings.keys.p1Down) { menuSel = (menuSel + 1) % MENU_ITEMS.length; sfx.menu(); }
  else if (code === settings.keys.p1Power || code === 'Enter') activateMenu(menuSel);
  menuIdle = 0;
}
function activateMenu(i) {
  const m = MENU_MODES[i];
  if (m === 'settings') { openDialog('settingsDrawer', null); return; }
  if (m === 'online-create') { openDialog('onlineDrawer', 'mode'); return; }
  if (m === 'quick') { startQuick(2); return; }
  startLocal(m);
}
canvas.addEventListener('pointerdown', e => {
  audio();
  if (mode !== 'menu' || anyDialogOpen()) return;
  const r = canvas.getBoundingClientRect();
  const y = (e.clientY - r.top) / r.height * 304;
  const i = Math.round((y - 104) / 22);
  if (i >= 0 && i < MENU_ITEMS.length && Math.abs(y - (104 + i * 22)) < 11) { menuSel = i; activateMenu(i); }
});

function handleEvents(events) {
  (events || []).forEach(ev => {
    if (ev.type === 'jump') sfx.jump();
    else if (ev.type === 'dive') sfx.dive();
    else if (ev.type === 'pika') sfx.pika();
    else if (ev.type === 'powerHit') sfx.powerHit();
    else if (ev.type === 'hit') sfx.hit();
    else if (ev.type === 'ground') sfx.ground();
    else if (ev.type === 'score') { sfx.score(); setStatus((ev.scorer === 0 ? '1P' : '2P') + ' 得分！' + ev.scores[0] + ' - ' + ev.scores[1]); if (navigator.vibrate) navigator.vibrate(60); }
    else if (ev.type === 'win') { sfx.win(); setStatus('🏆 ' + (ev.winner === 0 ? '1P' : '2P') + ' 獲勝 ' + ev.scores[0] + ' - ' + ev.scores[1]);
      if (mode !== 'online') setTimeout(() => { if (mode !== 'menu' && mode !== 'online')
        showEnd('🏆 ' + (ev.winner === 0 ? '1P' : '2P') + ' 獲勝', ev.scores[0] + ' - ' + ev.scores[1]); }, 1200); }
    else if (ev.type === 'pipi') sfx.pipi();
    else if (ev.type === 'ended' && recording) {
      localStorage.setItem('pikaV3Replay', JSON.stringify(recording));
      setStatus('比賽結束。可按「回放上一場」重播（輸入序列＋種子）。');
    }
  });
}

/* fixed-timestep loop with accumulator: same logic speed at 60/120/144Hz */
let lastTs = 0, acc = 0;
function frame(ts) {
  requestAnimationFrame(frame);
  if (!lastTs) lastTs = ts;
  let dt = Math.min(250, ts - lastTs); lastTs = ts;
  tick++;
  stepClouds();
  const fps = mode === 'online' ? online.fps : settings.fps;
  const stepMs = 1000 / fps;

  if (mode === 'shot') {
    if (window.__shotScene === 'menu') drawMenu(ctx, bgOpts({ tick: 40, clouds, selected: 0, items: MENU_ITEMS }));
    else if (curSnap) drawScene(ctx, curSnap, bgOpts({ tick: 40, clouds, markerSide: window.__shotMarker ?? -1, names: window.__shotNames || null }));
    return;
  }
  if (mode === 'menu') {
    menuIdle++;
    /* V4.1: no auto AI demo (looked like game already started) */
    drawMenu(ctx, bgOpts({ tick, clouds, selected: menuSel, items: MENU_ITEMS }));
    return;
  }
  if (mode === 'online') {
    sendOnlineInputIfChanged();
    // V3.3 client-side prediction: step own player locally at logic fps,
    // no waiting for the server round-trip.
    if (online.predictor && online.predictor.game && !online.spectator) {
      acc += dt;
      let steps = 0;
      while (acc >= stepMs && steps < 6) {
        acc -= stepMs; steps++;
        const inp = myOnlineInput();
        inp.p = powerPulse[online.side] ? 1 : 0;
        powerPulse[online.side] = 0;
        online.predictor.stepLocal(inp);
      }
      if (steps === 6) acc = 0;
    }
    drawOnline(ts);
    return;
  }
  if (!game) return;
  if (!paused) {
    acc += dt;
    let steps = 0;
    while (acc >= stepMs && steps < 6) {
      acc -= stepMs; steps++;
      prevSnap = curSnap;
      let inputs;
      if (mode === 'replay' && replay) {
        inputs = replay.inputs[replay.i++] || [{ x:0,y:0,p:0 }, { x:0,y:0,p:0 }];
        if (replay.i > replay.inputs.length) { setStatus('回放結束'); stopToMenu(); return; }
      } else {
        inputs = game.players.map((_, i) => localInput(i === 0 ? 0 : 1));
        if (recording) recording.inputs.push(inputs);
      }
      powerPulse = [0, 0, 0, 0];
      handleEvents(game.step(inputs));
      curSnap = game.snapshot();
    }
    if (steps === 6) acc = 0;
  }
  const alpha = paused ? 1 : Math.min(1, acc / stepMs);
  drawScene(ctx, interpolate(prevSnap, curSnap, alpha),
    bgOpts({ tick, clouds, markerSide: mode === 'pk4' ? 0 : (mode === 'ai' || mode === 'practice' ? settings.side : -1),
      banner: paused ? '暫停中' : null }));
  setHud();
}
function interpolate(a, b, alpha) {
  if (!a || !b || alpha >= 1) return b;
  const lerp = (u, v) => u + (v - u) * alpha;
  const s = JSON.parse(JSON.stringify(b));
  s.ball.x = lerp(a.ball.x, b.ball.x); s.ball.y = lerp(a.ball.y, b.ball.y);
  s.players.forEach((p, i) => { p.x = lerp(a.players[i].x, b.players[i].x); p.y = lerp(a.players[i].y, b.players[i].y); });
  return s;
}
requestAnimationFrame(frame);

/* ---------- online ---------- */
const online = { ws: null, side: -1, code: null, token: null, fps: 25,
                 snaps: [], lastInput: '', ping: null, names: [null, null], spectator: false,
                 predictor: null, interp: new Net.Interpolator(70),
                 seq: 0, lastSentAt: 0, corrX: 0, corrY: 0,
                 queueing: false, roomState: null, lastRoom: null };
function nick() { return $('nick').value.trim(); }
function requireNick() {
  const n = nick();
  if (!n) {
    openDialog('onlineDrawer', 'mode');
    setStatus('請先輸入暱稱（必填），朋友才看得到你是誰');
    $('nick').focus(); $('nick').style.borderColor = '#ff6b6b';
    return null;
  }
  $('nick').style.borderColor = '';
  settings.nick = n; saveSettings();
  return n;
}
function roomCodeInput() { return $('roomCode').value.replace(/\D/g, '').slice(0, 8); }
function validCodeOrBlank(c) { return c === '' || /^\d{3,8}$/.test(c); }
function onlineSettings(playerCount) {
  return { winScore: settings.winScore, fps: settings.fps,
           playerCount: playerCount === 4 ? 4 : 2, aiDifficulty: settings.ai };
}
function sendWs(o) { if (online.ws && online.ws.readyState === 1) online.ws.send(JSON.stringify(o)); }
let wsCallbacks = [];
function connectOnline(after) {
  audio();
  if (online.ws && online.ws.readyState === 1) { if (after) after(); return; }
  if (online.ws && online.ws.readyState === 0) { if (after) wsCallbacks.push(after); return; } // V4.1: never open a 2nd socket
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(proto + '//' + location.host);
  online.ws = ws;
  if (after) wsCallbacks.push(after);
  ws.onopen = () => { setStatus('已連上伺服器'); const cbs = wsCallbacks; wsCallbacks = [];
    cbs.forEach(cb => cb()); startPing(); };
  ws.onmessage = e => onWs(JSON.parse(e.data));
  ws.onclose = () => {
    if (online.ws === ws) online.ws = null;
    wsCallbacks = []; clearPendingOnline();
    if (online.code && online.token) { setStatus('連線中斷，嘗試自動重連…'); setTimeout(tryReconnect, 1200); }
    else if (online.queueing) { online.queueing = false; hideReady(); setStatus('連線中斷，請重新配對'); }
  };
}
function beginPendingOnline(label) {
  if (pendingOnline) { setStatus('⏳ ' + pendingOnline + '處理中，請勿重複按'); return false; }
  if (online.code || online.queueing) { setStatus('你已在房間/配對中，先離開再重新加入'); return false; }
  pendingOnline = label;
  setTimeout(() => clearPendingOnline(), 8000);
  return true;
}
function clearPendingOnline() { pendingOnline = null; }
function tryReconnect() {
  connectOnline(() => sendWs({ t: 'reconnect', code: online.code, token: online.token }));
}
let pingTimer = null;
function startPing() {
  clearInterval(pingTimer);
  pingTimer = setInterval(() => sendWs({ t: 'ping', ts: performance.now() }), 1000);
  sendWs({ t: 'ping', ts: performance.now() });
}
/* V3.6 ready overlay: lobby state is shown center-stage (the old ready
   button lived in a closed drawer, so quick-match players never saw it). */
function showReady(title, sub, opts) {
  opts = opts || {};
  $('readyTitle').textContent = title;
  $('readySub').textContent = sub;
  const btn = $('btnReadyBig');
  btn.style.display = opts.hideReady ? 'none' : '';
  btn.disabled = !!opts.readyDisabled;
  btn.textContent = opts.readyText || '✅ 準備好了';
  btn.classList.toggle('done', !!opts.readyDone);
  $('btnReadyRequeue').style.display = opts.requeue ? '' : 'none';
  $('btnReadyCancel').textContent = opts.cancelText || '取消 / 離開';
  $('readyOverlay').classList.add('open');
}
function hideReady() { $('readyOverlay').classList.remove('open'); }
const SLOT_LABEL = ['左隊1', '左隊2', '右隊1', '右隊2'];
function slotLabel(i, n) { return n === 4 ? SLOT_LABEL[i] : (i + 1) + 'P'; }
const DIFF_LABEL = { easy: '簡單', normal: '普通', hard: '困難', super: '超級' };
function slotText(pl) {
  if (!pl) return '真人空位（等待加入）';
  if (pl.closed) return '🚫 已關閉';
  return pl.name + (pl.isAI ? ' 🤖' + (DIFF_LABEL[pl.difficulty] || '') : '') +
    (!pl.online ? '（離線）' : pl.ready ? ' ✓' : ' …');
}
function renderReadyPlayers(room) {
  const box = $('readyPlayers'); box.innerHTML = '';
  room.players.forEach((pl, i) => {
    const el = document.createElement('span');
    el.textContent = slotLabel(i, room.players.length) + ' ' + slotText(pl);
    el.classList.toggle('done', !!(pl && !pl.closed && pl.ready && pl.online));
    box.appendChild(el);
  });
  const pres = $('presenceList');
  if (pres) pres.textContent = '房間成員：' + room.players.map((pl, i) =>
    slotLabel(i, room.players.length) + ' ' + slotText(pl)).join('　');
  renderSlotCtl(room);
}
/* V3.9: host sets each non-human slot (AI difficulty / human vacancy /
   closed); anyone can switch team when the other side has an empty slot. */
function renderSlotCtl(room) {
  const ctl = $('slotCtl'); if (!ctl) return;
  ctl.innerHTML = '';
  const inLobby = room.state === 'lobby' && online.side >= 0 && !online.spectator;
  const me = inLobby ? room.players[online.side] : null;
  const isHost = !!(me && me.host);
  const sw = $('btnSwitchTeam');
  if (sw) {
    const mySide = room.players.length === 4 ? (online.side < 2 ? 0 : 1) : online.side;
    const hasEmptyOther = room.players.some((pl, i) => !pl &&
      (room.players.length === 4 ? (i < 2 ? 0 : 1) : i) !== mySide);
    sw.style.display = inLobby ? '' : 'none';
    sw.disabled = false; // V4.0 swap even when other side occupied
    sw.textContent = '🔀 切換隊伍（到' + (mySide === 0 ? '右隊' : '左隊') + (hasEmptyOther ? '' : '，與對面交換') + '）';
  }
  if (!inLobby || !isHost) return;
  room.players.forEach((pl, i) => {
    if (pl && !pl.isAI && !pl.closed) return; // human slot: not editable
    const div = document.createElement('div'); div.className = 'slot';
    const b = document.createElement('b');
    b.textContent = slotLabel(i, room.players.length) + '：' + slotText(pl);
    const sel = document.createElement('select');
    sel.innerHTML = '<option value="empty">👤 真人空位（等人加入）</option>' +
      '<option value="ai:easy">🤖 電腦・簡單</option>' +
      '<option value="ai:normal">🤖 電腦・普通</option>' +
      '<option value="ai:hard">🤖 電腦・困難</option>' +
      '<option value="closed">🚫 關閉（少人開打）</option>';
    sel.value = !pl ? 'empty' : pl.closed ? 'closed' : 'ai:' + (pl.difficulty || 'normal');
    sel.onchange = () => {
      const v = sel.value;
      if (v.startsWith('ai:')) sendWs({ t: 'setSlot', slot: i, kind: 'ai', difficulty: v.slice(3) });
      else sendWs({ t: 'setSlot', slot: i, kind: v });
    };
    div.appendChild(b); div.appendChild(sel); ctl.appendChild(div);
  });
}
function startQuick(playerCount) {
  if (!beginPendingOnline('快速配對')) return;
  const n = requireNick(); if (!n) { clearPendingOnline(); return; }
  closeAllDialogs(); navStack = [];
  audio();
  online.queueing = true; online.quickCount = playerCount === 4 ? 4 : 2;
  showReady('⚡ 快速配對中…', '正在尋找' + (online.quickCount === 4 ? '隊友與對手（4人 PK，不足補電腦）' : '對手') +
    '，請稍候\n配到後會在這裡顯示「準備好了」',
    { readyDisabled: true, readyText: '⏳ 等待中…', cancelText: '取消配對' });
  renderReadyPlayers({ players: Array(online.quickCount).fill(null) });
  connectOnline(() => sendWs({ t: 'quick', name: n, settings: onlineSettings(online.quickCount) }));
}
function onWs(m) {
  if (m.t === 'pong') {
    const raw = performance.now() - m.ts;
    online.ping = online.ping == null ? Math.round(raw)
      : Math.round(online.ping * 0.6 + raw * 0.4); // smoothed
    const dot = online.ping < 80 ? '🟢' : online.ping < 150 ? '🟡' : '🔴';
    $('hudPing').textContent = dot + ' Ping ' + online.ping + ' ms';
  } else if (m.t === 'joined' || m.t === 'rejoined') {
    online.code = m.code; online.side = m.side; online.spectator = !!m.spectator;
    document.body.classList.toggle('spectator', online.spectator); refreshTouchVisibility();
    if (m.token) { online.token = m.token; sessionStorage.setItem('pikaV3Room', JSON.stringify({ code: m.code, token: m.token })); }
    clearPendingOnline(); closeAllDialogs(); navStack = []; hideEnd();
    mode = 'online'; setBodyState();
    $('hudRoom').textContent = '房碼 ' + m.code + (m.spectator ? '（觀戰）' : '（你是 ' + slotLabel(m.side, m.room ? m.room.players.length : 2) + '）');
    if (m.room) setCourtW(m.room.courtW);
    $('btnReady').disabled = !!m.spectator; $('btnCopy').disabled = false; $('btnLeave').disabled = false;
    if (m.d) applyAuthState(Net.decodeState(m.d), true);
    online.queueing = false;
    setStatus(m.t === 'rejoined' ? '已重連，局勢保留！' : '已加入房碼 ' + m.code + '，全員按「準備好了」開局');
    closeJoinDialog();
    updateRoomInfo(m.room); setHud();
    if (online.spectator || (m.room && m.room.state !== 'lobby')) hideReady();
  } else if (m.t === 'teamSwitched') {
    online.side = m.side;
    setStatus('🔀 已切換隊伍，現在是 ' + slotLabel(m.side, m.room.players.length));
    updateRoomInfo(m.room);
  } else if (m.t === 'playerJoined') {
    setStatus('👋 ' + m.name + ' 加入了房間（' + slotLabel(m.side, m.room.players.length) + '）');
    updateRoomInfo(m.room);
  } else if (m.t === 'aiFilled') {
    setStatus('🤖 已補 ' + m.filled + ' 名電腦，人齊了，按「準備好了」開局');
    updateRoomInfo(m.room);
  } else if (m.t === 'room') {
    updateRoomInfo(m.room);
  } else if (m.t === 'matched') {
    clearPendingOnline(); online.queueing = false;
    setStatus('快速配對成功！對手已加入，請按「準備好了」');
    if (m.room) updateRoomInfo(m.room);
    showReady('🎉 配對成功！', '對手已加入\n雙方都按「準備好了」就開局', {});
    if (m.room) renderReadyPlayers(m.room);
  } else if (m.t === 'queued') {
    clearPendingOnline(); online.queueing = true;
    setStatus('快速配對排隊中，等待對手…');
    showReady('⚡ 快速配對中…', '正在尋找對手，請稍候\n配到對手後會在這裡顯示「準備好了」',
      { readyDisabled: true, readyText: '⏳ 等待對手…', cancelText: '取消配對' });
  } else if (m.t === 'queueCancelled') {
    clearPendingOnline(); online.queueing = false; hideReady(); setStatus('已取消快速配對');
  } else if (m.t === 'queueTimeout') {
    clearPendingOnline(); online.queueing = false;
    setStatus('⏰ 快速配對逾時，還沒找到對手');
    showReady('⏰ 配對逾時', '等了一陣子還沒找到對手\n可以重新配對，或改開好友房間',
      { readyDisabled: true, readyText: '尚未配到對手', requeue: true, cancelText: '回首頁' });
  } else if (m.t === 'readyTimeout') {
    setStatus('⏰ 準備逾時，雙方準備狀態已重置');
    showReady('⏰ 準備逾時', '有人還沒按準備，狀態已重置\n重新按「準備好了」，或重新配對',
      { requeue: true });
    if (online.lastRoom) renderReadyPlayers(online.lastRoom);
  } else if (m.t === 'opponentLeftLobby') {
    setStatus('⚠️ ' + (m.name || '對手') + ' 已離開房間'); if (m.room) updateRoomInfo(m.room);
    showReady('⚠️ 對手已離開', '對手在開局前離開了\n可以重新快速配對，或留在房間等朋友加入（房碼 ' + (online.code || '') + '）',
      { readyDisabled: true, readyText: '等待新對手…', requeue: true, cancelText: '離開房間' });
    if (online.lastRoom) renderReadyPlayers(online.lastRoom);
  } else if (m.t === 'start') {
    clearPendingOnline(); online.queueing = false; hideReady(); hideEnd(); closeAllDialogs();
    document.body.classList.remove('lobby'); online.roomState = 'playing'; refreshTouchVisibility();
    online.fps = m.settings.fps;
    applyAuthState(Net.decodeState(m.d), true);
    $('btnRematch').disabled = true;
    startMusic(); setStatus('比賽開始！');
  } else if (m.t === 'snap') {
    const state = Net.decodeState(m.d);
    applyAuthState(state, false);
    handleEvents(m.ev);
    if (state.phase === 'ended') { $('btnRematch').disabled = online.spectator;
      if (!online.spectator && !$('endOverlay').classList.contains('open'))
        showEnd('🏆 比賽結束', state.scores[0] + ' - ' + state.scores[1], '🔄 再來一局（需全員同意）'); }
    setHud();
  } else if (m.t === 'opponentLeft') {
    setStatus('⚠️ 對手離線，保留局勢 ' + Math.round(m.graceMs / 1000) + ' 秒等待重連…');
    if (online.roomState === 'lobby') {
      showReady('⚠️ 對手離線', '等待對手重連中…\n等不到可以重新配對',
        { readyDisabled: true, readyText: '等待對手…', requeue: true, cancelText: '離開房間' });
    }
  } else if (m.t === 'opponentBack') {
    setStatus('對手已重連，繼續比賽！');
  } else if (m.t === 'paused') {
    paused = !!m.paused;
    setStatus(m.paused ? '對方暫停了比賽' : '比賽繼續');
  } else if (m.t === 'roomClosed') {
    setStatus('房間已過期關閉');
    showReady('房間已關閉', '房間已過期\n可以重新快速配對',
      { readyDisabled: true, readyText: '房間已關閉', requeue: true, cancelText: '回首頁' });
    online.code = null; online.token = null; online.side = -1; clearPendingOnline();
  } else if (m.t === 'error') {
    clearPendingOnline();
    setStatus('❌ ' + m.message);
  }
}
function updateRoomInfo(room) {
  if (!room) return;
  online.lastRoom = room; online.roomState = room.state;
  document.body.classList.toggle('lobby', room.state === 'lobby'); refreshTouchVisibility();
  online.names = room.players.map(p => p ? p.name : null);
  const fillBtn = $('btnFillAI');
  const meHost = online.side >= 0 && room.players[online.side] && room.players[online.side].host;
  if (fillBtn) fillBtn.disabled = !(room.state === 'lobby' && meHost && room.players.some(p => !p));
  setCourtW(room.courtW);
  if (room.state === 'lobby' && !online.spectator && online.side >= 0) {
    renderReadyPlayers(room);
    const me = room.players[online.side];
    const others = room.players.filter((p, i) => i !== online.side);
    const joined = others.filter(Boolean);
    const allIn = room.players.every(Boolean); // empty human slot still waiting
    const allReady = allIn && room.players.every(p => p.closed || (p.ready && p.online));
    $('btnReady').disabled = !me || me.ready;
    $('btnReady').textContent = me && me.ready ? '✓ 已準備' : '準備好了';
    const list = room.players.map((p, i) => slotLabel(i, room.players.length) + ' ' + slotText(p)).join('\n');
    if (allReady) {
      showReady('🚀 全員準備好了', list + '\n比賽即將開始…',
        { readyDisabled: true, readyDone: true, readyText: '✓ 全員已準備', cancelText: '離開房間' });
    } else if (!allIn) {
      showReady('🏠 等待朋友加入', '數字房碼：' + room.code + '（朋友打這組數字加入）' +
        '\n' + list + '\n房主可把空位改電腦/關閉，或按「補電腦」',
        { readyDisabled: !!(me && me.ready), readyDone: !!(me && me.ready),
          readyText: me && me.ready ? '✓ 你已準備，等待朋友加入…' : '✅ 準備好了',
          cancelText: '離開房間' });
    } else if (me && me.ready) {
      showReady('⏳ 等待其他人準備', list,
        { readyDisabled: true, readyDone: true, readyText: '✓ 你已準備，等待其他人…',
          requeue: true, cancelText: '離開房間' });
    } else {
      showReady('🎉 人齊了！', list + '\n全員按「準備好了」就開局',
        { cancelText: '離開房間' });
    }
    renderReadyPlayers(room);
  } else if (room.state !== 'lobby') {
    hideReady();
  }
  $('roomInfo').textContent = room.players.map((p, i) =>
    slotLabel(i, room.players.length) + ' ' + slotText(p)).join('　') +
    '　勝分 ' + room.settings.winScore + ' / ' + room.settings.fps + 'FPS';
}
function myOnlineInput() {
  // either key set controls you online (original P2P behaviour)
  const a = localInput(0), b = localInput(1);
  return { x: a.x !== 0 ? a.x : b.x, y: a.y !== 0 ? a.y : b.y };
}
/* V3.3: authoritative state -> interpolation buffer + prediction reconcile.
   Correction offset decays smoothly so reconciliation never snaps visibly. */
function applyAuthState(state, reset) {
  setCourtW(state.courtW);
  const snap = Net.renderSnap(state);
  curSnap = snap;
  online.interp.push(snap, performance.now());
  if (online.side >= 0 && !online.spectator) {
    if (!online.predictor || reset) {
      online.predictor = new Net.Predictor(Game, online.side);
      online.predictor.reset(state);
      online.corrX = online.corrY = 0;
    } else {
      const before = online.predictor.snapshot();
      online.predictor.onAuthoritative(state);
      const after = online.predictor.snapshot();
      if (before && after) {
        online.corrX += before.players[online.side].x - after.players[online.side].x;
        online.corrY += before.players[online.side].y - after.players[online.side].y;
        const cap = 24; // never let smoothing offset run away
        online.corrX = Math.max(-cap, Math.min(cap, online.corrX));
        online.corrY = Math.max(-cap, Math.min(cap, online.corrY));
      }
    }
  }
}
function sendOnlineInputIfChanged() {
  if (online.side < 0) return;
  const inp = myOnlineInput();
  const key = inp.x + ',' + inp.y;
  const now = performance.now();
  // send on change immediately; heartbeat resend every 500 ms so a lost
  // packet or server restart cannot leave a stuck direction
  if (key !== online.lastInput || now - online.lastSentAt > 500) {
    online.lastInput = key; online.lastSentAt = now;
    sendWs({ t: 'input', x: inp.x, y: inp.y, p: 0, seq: ++online.seq });
  }
}
function sendOnlinePower() {
  if (online.side < 0) return;
  const inp = myOnlineInput();
  online.lastSentAt = performance.now();
  sendWs({ t: 'input', x: inp.x, y: inp.y, p: 1, seq: ++online.seq });
}
function drawOnline(ts) {
  // opponent + ball from the ~70 ms interpolation buffer (smooth, no stepping)
  let snap = online.interp.sample(ts);
  if (!snap) {
    drawMenu(ctx, bgOpts({ tick, clouds, selected: -1, items: [] }));
    return;
  }
  snap = JSON.parse(JSON.stringify(snap));
  // own player from local prediction (immediate response) + smoothed correction
  if (online.predictor && online.side >= 0 && !online.spectator) {
    const pred = online.predictor.snapshot();
    if (pred) {
      const me = pred.players[online.side];
      snap.players[online.side] = Object.assign({}, me, {
        x: me.x + online.corrX, y: me.y + online.corrY,
      });
      online.corrX *= 0.75; online.corrY *= 0.75; // smooth pull-back
      if (Math.abs(online.corrX) < 0.05) online.corrX = 0;
      if (Math.abs(online.corrY) < 0.05) online.corrY = 0;
    }
  }
  drawScene(ctx, snap, bgOpts({ tick, clouds, markerSide: online.side, names: online.names }));
}
function leaveOnline(notify = true) {
  clearPendingOnline(); closeAllDialogs(); navStack = [];
  if (notify) sendWs({ t: 'leave' });
  online.code = null; online.token = null; online.side = -1; online.snaps = [];
  online.queueing = false; online.roomState = null; online.lastRoom = null; hideReady();
  online.spectator = false; document.body.classList.remove('spectator','lobby');
  online.predictor = null; online.interp.clear(); online.corrX = online.corrY = 0;
  sessionStorage.removeItem('pikaV3Room');
  $('hudRoom').textContent = '未連線'; $('roomInfo').textContent = '';
  $('btnReady').disabled = $('btnRematch').disabled = $('btnCopy').disabled = $('btnLeave').disabled = true;
  stopToMenu();
}

/* ---------- UI wiring ---------- */
function openModeDialog() { audio(); if ($('modeDialog').classList.contains('open')) return; openDialog('modeDialog'); }
function closeModeDialog() { const d = $('modeDialog'); if (d) d.classList.remove('open'); }
$('btnStartGame').onclick = () => { if (mode !== 'menu' || !lockAction(700)) return; openModeDialog(); };
$('btnModeCancel').onclick = () => goBack('modeDialog');
$('modeDialog').addEventListener('click', e => { if (e.target.id === 'modeDialog') closeModeDialog(); });
document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => {
  if (b.disabled) return; b.disabled = true; setTimeout(() => b.disabled = false, 800);
  audio(); closeAllDialogs(); navStack = [];
  if (b.dataset.mode === 'replay') {
    const raw = localStorage.getItem('pikaV3Replay');
    if (!raw) { setStatus('尚無回放紀錄，先打完一場單人/同機比賽'); return; }
    const r = JSON.parse(raw);
    game = new Game({ winScore: r.winScore, fps: r.fps, practice: r.practice, ai: r.ai, seed: r.seed });
    replay = { inputs: r.inputs, i: 0 }; recording = null; mode = 'replay'; paused = false;
    prevSnap = curSnap = game.snapshot(); setHud(); setStatus('回放中（' + r.inputs.length + ' 幀）');
    return;
  }
  startLocal(b.dataset.mode);
});
$('btnStop').onclick = () => { if (mode === 'online') leaveOnline(); else stopToMenu(); };
$('btnPause').onclick = () => {
  if (mode === 'online') { paused = !paused; sendWs({ t: 'pause', paused }); }
  else { paused = !paused; setStatus(paused ? '暫停中' : '繼續'); }
};
/* Fullscreen: real API when available; iOS Safari has no element
   Fullscreen API / orientation lock, so fall back to pseudo-fullscreen
   (fixed 100dvh stage, scroll locked, exit button) instead of erroring. */
let pseudoFs = false, savedScrollY = 0;
function updatePortrait() {
  document.body.classList.toggle('portrait', window.innerHeight > window.innerWidth);
}
function enterFsLayout() {
  savedScrollY = window.scrollY || 0;
  document.documentElement.classList.add('fs-lock');
  document.body.classList.add('fs');
  updatePortrait();
  if (!touchOn) { touchOn = true; applyTouchStyle(); }
  window.scrollTo(0, 0);
}
function exitFsLayout() {
  pseudoFs = false;
  document.documentElement.classList.remove('fs-lock');
  document.body.classList.remove('fs', 'portrait');
  window.scrollTo(0, savedScrollY);
}
$('btnFs').onclick = async () => {
  const el = document.documentElement;
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (req) {
    try {
      const p = req.call(el);
      if (p && p.then) await p;
      enterFsLayout();
      if (screen.orientation && screen.orientation.lock)
        await screen.orientation.lock('landscape').catch(() => {});
      return;
    } catch (e) { /* fall through to pseudo-fullscreen */ }
  }
  pseudoFs = true;
  enterFsLayout();
  setStatus('已切換滿版模式（iPhone 請轉橫向；分享→加入主畫面可真全螢幕）');
};
$('btnExitFs').onclick = async () => {
  if (document.fullscreenElement && document.exitFullscreen) {
    try { await document.exitFullscreen(); } catch (e) {}
  }
  exitFsLayout();
};
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && !pseudoFs) exitFsLayout();
});
document.addEventListener('webkitfullscreenchange', () => {
  if (!document.webkitFullscreenElement && !pseudoFs) exitFsLayout();
});
window.addEventListener('resize', updatePortrait);
window.addEventListener('orientationchange', () => setTimeout(updatePortrait, 60));
/* lock scroll / pull-to-refresh while in fullscreen layout */
document.addEventListener('touchmove', (e) => {
  if (document.body.classList.contains('fs')) e.preventDefault();
}, { passive: false });
/* already launched from home screen (standalone) = true fullscreen on iOS */
if (window.navigator.standalone || (window.matchMedia &&
    window.matchMedia('(display-mode: fullscreen)').matches)) {
  const h = $('a2hsHint'); if (h) h.textContent = '📱 已從主畫面全螢幕開啟，按「手機全螢幕」填滿畫面並轉橫向遊玩。';
}
function createRoom(playerCount) {
  if (!beginPendingOnline('開房')) return;
  const n = requireNick(); if (!n) { clearPendingOnline(); return; }
  const code = roomCodeInput();
  if (!validCodeOrBlank(code)) { clearPendingOnline(); setStatus('房碼只能用數字 3–8 位，例如 123（留空自動產生）'); $('roomCode').focus(); return; }
  connectOnline(() => sendWs({ t: 'create', name: n, code, settings: onlineSettings(playerCount) }));
}
$('btnCreate').onclick = () => createRoom(2);
$('btnCreate4').onclick = () => createRoom(4);
$('btnFillAI').onclick = () => { if (!lockAction(700)) return; sendWs({ t: 'fillAI' }); };
$('btnQuick4').onclick = () => startQuick(4);
$('btnSwitchTeam').onclick = e => { if (!lockAction(700)) return; sendWs({ t: 'switchTeam' }); };
/* V3.9 join dialog: nickname + numeric code, confirm to join */
function openJoinDialog(spectate) {
  openDialog('joinDialog', $('onlineDrawer').classList.contains('open') ? 'online' : null);
  $('joinNick').value = nick() || settings.nick || '';
  $('joinCode').value = roomCodeInput();
  $('joinTitle').textContent = spectate ? '👀 觀戰加入' : '➕ 加入房間';
  setTimeout(() => ($('joinNick').value ? $('joinCode') : $('joinNick')).focus(), 30);
}
function closeJoinDialog() { const d = $('joinDialog'); if (d) d.classList.remove('open'); }
function confirmJoin(spectate) {
  if (!beginPendingOnline('加入房間')) return;
  const n = $('joinNick').value.trim();
  const code = $('joinCode').value.replace(/\D/g, '');
  if (!n) { clearPendingOnline(); setStatus('請先輸入暱稱（必填）'); $('joinNick').focus(); return; }
  if (!/^\d{3,8}$/.test(code)) { clearPendingOnline(); setStatus('房碼只能用數字 3–8 位，例如 123'); $('joinCode').focus(); return; }
  $('nick').value = n; settings.nick = n; saveSettings(); $('roomCode').value = code;
  connectOnline(() => sendWs({ t: 'join', code, name: n, spectate: !!spectate }));
}
$('btnJoin').onclick = () => openJoinDialog(false);
$('btnSpectate').onclick = () => openJoinDialog(true);
$('btnJoinConfirm').onclick = () => confirmJoin(false);
$('btnJoinSpectate').onclick = () => confirmJoin(true);
$('btnJoinCancel').onclick = () => goBack('joinDialog');
$('joinDialog').addEventListener('click', e => { if (e.target.id === 'joinDialog') closeJoinDialog(); });
['joinNick', 'joinCode'].forEach(id => $(id).addEventListener('keydown', e => {
  if (e.key === 'Enter') confirmJoin(false);
}));
['roomCode', 'joinCode'].forEach(id => $(id).addEventListener('input', e => {
  e.target.value = e.target.value.replace(/\D/g, '').slice(0, 8);
}));
$('btnQuick').onclick = () => startQuick(2);
function pressReady() {
  sfx.confirm();
  sendWs({ t: 'ready', ready: true });
  setStatus('已準備，等待對手…');
  const btn = $('btnReadyBig');
  btn.disabled = true; btn.classList.add('done');
  btn.textContent = '✓ 你已準備，等待對手…';
  $('btnReady').disabled = true; $('btnReady').textContent = '✓ 已準備';
}
$('btnReady').onclick = pressReady;
$('btnReadyBig').onclick = pressReady;
$('btnReadyCancel').onclick = () => {
  if (!lockAction(600)) return;
  if (online.queueing) { sendWs({ t: 'cancelQuick' }); online.queueing = false; clearPendingOnline(); hideReady(); setStatus('已取消快速配對'); openModeDialog(); }
  else { leaveOnline(); openModeDialog(); }
};
$('btnReadyRequeue').onclick = () => {
  if (!lockAction(800)) return; hideReady();
  if (online.code) { sendWs({ t: 'leave' }); online.code = null; online.token = null; online.side = -1;
    sessionStorage.removeItem('pikaV3Room'); }
  startQuick(online.quickCount || 2);
};
$('btnRematch').onclick = () => { if (!lockAction(1000)) return; sendWs({ t: 'rematch', agree: true }); setStatus('已同意再來一局，等待對手同意…'); };
$('btnLeave').onclick = () => leaveOnline();
$('btnCopy').onclick = async () => {
  const link = location.origin + location.pathname + '?room=' + online.code;
  try { await navigator.clipboard.writeText(link); setStatus('邀請連結已複製：' + link); }
  catch { setStatus('邀請連結：' + link); }
};
$('btnTouch').onclick = () => { touchOn = !touchOn; applyTouchStyle(); };

function bindSettings() {
  $('setWin').value = settings.winScore; $('setSpeed').value = settings.fps;
  $('setAi').value = settings.ai; $('setSide').value = settings.side;
  $('setMusic').checked = settings.music; $('setSfx').checked = settings.sfx;
  $('volMusic').value = settings.volMusic; $('volSfx').value = settings.volSfx;
  $('touchSize').value = settings.touchSize; $('touchOpacity').value = settings.touchOpacity;
  $('nick').value = settings.nick || ''; $('setBg').value = settings.background || 'factory';
  $('setStickVertical').checked = settings.stickVertical !== false;
  const upd = () => {
    settings.winScore = +$('setWin').value; settings.fps = +$('setSpeed').value;
    settings.ai = $('setAi').value; settings.side = +$('setSide').value;
    settings.music = $('setMusic').checked; settings.sfx = $('setSfx').checked;
    settings.volMusic = +$('volMusic').value; settings.volSfx = +$('volSfx').value;
    settings.touchSize = +$('touchSize').value; settings.touchOpacity = +$('touchOpacity').value;
    settings.nick = $('nick').value; settings.background = $('setBg').value;
    settings.stickVertical = $('setStickVertical').checked;
    if (!settings.stickVertical) { touchHeld.delete('stickJump'); touchHeld.delete('stickDown'); }
    saveSettings(); applyTouchStyle(); applyBackground();
    if (!settings.music) stopMusic(); else if (mode !== 'menu') startMusic();
  };
  ['setWin','setSpeed','setAi','setSide','setMusic','setSfx','volMusic','volSfx','touchSize','touchOpacity','nick','setBg','setStickVertical']
    .forEach(id => $(id).addEventListener('change', upd));
}
bindSettings(); renderKeyBinds(); applyTouchStyle(); setHud();
$('nick').addEventListener('input', e => { settings.nick = e.target.value.trim(); saveSettings(); });


/* ---------- V3.4 simplified home + in-game pause menu ---------- */
function toggleDrawer(id, force, backTo) {
  const el = $(id); if (!el) return;
  const open = force !== undefined ? force : !el.classList.contains('open');
  if (open) openDialog(id, backTo !== undefined ? backTo : null);
  else closeDialog(id);
}
function setPausedUI(v) {
  if (mode === 'online') { paused = v; sendWs({ t: 'pause', paused }); }
  else paused = v;
  setStatus(paused ? '暫停中' : (mode === 'menu' ? '' : '繼續'));
}
function syncSoundBtn() {
  $('pmSound').textContent = (settings.sfx || settings.music) ? '🔊 音效：開' : '🔇 音效：關';
}
function openPauseMenu() {
  if (mode === 'menu') { openDialog('settingsDrawer', null); return; }
  if (online.roomState === 'lobby') return; // ready panel already has back/cancel
  if (!paused && mode !== 'online') setPausedUI(true);
  else if (mode === 'online' && !online.spectator) setPausedUI(true);
  syncSoundBtn();
  openDialog('pauseOverlay');
}
function closePauseMenu() { const o = $('pauseOverlay'); if (o) o.classList.remove('open'); }
$('pauseBtn').onclick = () => { audio(); openPauseMenu(); };
$('pmResume').onclick = () => { closePauseMenu(); setPausedUI(false); };
$('pmRestart').onclick = () => {
  closePauseMenu();
  if (mode === 'online') { setPausedUI(false); $('btnRematch').click(); setStatus('已送出再來一局，等待對手同意'); }
  else startLocal(lastLocalMode);
};
$('pmModes').onclick = () => {
  closePauseMenu();
  if (mode === 'online') leaveOnline(); else stopToMenu();
  openModeDialog();
};
$('pmSound').onclick = () => {
  const on = !(settings.sfx || settings.music);
  settings.sfx = on; settings.music = on; saveSettings();
  $('setSfx').checked = on; $('setMusic').checked = on;
  if (!on) stopMusic(); else if (mode !== 'menu') startMusic();
  syncSoundBtn();
};
$('pmSettings').onclick = () => { openDialog('settingsDrawer', 'pause'); };
$('pmLeave').onclick = () => {
  closePauseMenu();
  if (mode === 'online') leaveOnline(); else stopToMenu();
  window.scrollTo({ top: 0, behavior: 'smooth' });
};
$('btnFriend').onclick = () => { audio(); openDialog('onlineDrawer', 'mode'); };
$('btnQuick2').onclick = () => { closeAllDialogs(); startQuick(2); };
$('btnSettingsTop').onclick = () => { audio(); if ($('settingsDrawer').classList.contains('open')) goBack('settingsDrawer'); else openDialog('settingsDrawer', mode === 'menu' ? null : 'pause'); };
document.querySelectorAll('.noticeLink').forEach(a => a.onclick = () => openDialog('noticeDrawer', 'settings'));
document.addEventListener('keydown', e => {
  if (e.code !== 'Escape') return;
  const openId = DIALOGS.find(id => $(id) && $(id).classList.contains('open'));
  if (openId === 'pauseOverlay') { closePauseMenu(); setPausedUI(false); }
  else if (openId) goBack(openId);
  else if (mode !== 'menu' && online.roomState !== 'lobby') openPauseMenu();
});
/* V4.1 back buttons + end overlay */
$('btnOnlineBack').onclick = () => goBack('onlineDrawer');
$('btnSettingsBack').onclick = () => goBack('settingsDrawer');
$('btnNoticeBack').onclick = () => goBack('noticeDrawer');
$('btnEndHome').onclick = () => { hideEnd(); if (mode === 'online') leaveOnline(); else stopToMenu(); };
$('btnEndModes').onclick = () => { hideEnd(); if (mode === 'online') leaveOnline(); else stopToMenu(); openModeDialog(); };
$('btnEndRematch').onclick = e => {
  if (!lockAction(1000)) return;
  if (mode === 'online') { e.target.disabled = true; e.target.textContent = '⏳ 已同意，等待其他人…';
    sendWs({ t: 'rematch', agree: true }); }
  else { hideEnd(); actionLockUntil = 0; startLocal(lastLocalMode); }
};



/* ---------- V3.7 YouTube video background (official embed, muted loop) ---------- */
const BG_VIDEO_ID = 'j9pc3SeI9uE'; // user-chosen background video
let bgPlayer = null, bgReady = false, bgSoundOn = false, bgFailed = false, bgTimer = null;
function bgFallback(msg) {
  if (bgFailed) return; bgFailed = true;
  settings.background = 'factory'; saveSettings();
  const sel = $('setBg'); if (sel) sel.value = 'factory';
  $('bgVideoWrap').classList.remove('on'); $('btnBgSound').classList.remove('on');
  setStatus(msg || '背景影片載入失敗，已退回工廠槽車背景');
}
function createBgPlayer() {
  if (bgPlayer || !window.YT || !YT.Player) return;
  bgPlayer = new YT.Player('bgVideoPlayer', {
    width: '100%', height: '100%', videoId: BG_VIDEO_ID,
    playerVars: { autoplay: 1, mute: 1, loop: 1, playlist: BG_VIDEO_ID, controls: 0,
      modestbranding: 1, rel: 0, playsinline: 1, disablekb: 1, fs: 0, iv_load_policy: 3 },
    events: {
      onReady: e => {
        bgReady = true; clearTimeout(bgTimer);
        e.target.mute(); e.target.setVolume(+($('bgVol').value || 70)); e.target.playVideo();
        if (bgSoundOn) e.target.unMute();
      },
      onStateChange: e => { if (e.data === YT.PlayerState.ENDED) e.target.playVideo(); },
      onError: () => bgFallback('背景影片無法播放（可能禁止嵌入），已退回工廠槽車背景'),
    },
  });
}
function applyBackground() {
  const on = settings.background === 'youtube' && !bgFailed;
  $('bgVideoWrap').classList.toggle('on', on);
  $('btnBgSound').classList.toggle('on', on);
  if (!on) {
    if (bgPlayer && bgReady) { bgPlayer.mute(); bgPlayer.pauseVideo(); }
    if (bgSoundOn) setBgSound(false, true);
    return;
  }
  if (!window.YT) {
    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(tag);
  } else createBgPlayer();
  if (bgPlayer && bgReady) bgPlayer.playVideo();
  clearTimeout(bgTimer);
  bgTimer = setTimeout(() => { if (!bgReady) bgFallback(); }, 15000);
}
function setBgSound(on, silent) {
  bgSoundOn = on;
  const btn = $('btnBgSound');
  btn.textContent = on ? '🔊 背景音樂開（按此靜音）' : '🔇 開啟背景音樂';
  btn.classList.toggle('playing', on);
  if (bgPlayer && bgReady) {
    if (on) { bgPlayer.unMute(); bgPlayer.setVolume(+($('bgVol').value || 70)); bgPlayer.playVideo(); }
    else bgPlayer.mute();
  }
  /* avoid overlap with music player */
  if (ytPlayer && ytReady) {
    if (on) { ytPlayer.pauseVideo(); ytPlaying = false; $('ytMiniPlay').textContent = '▶'; }
    else if (!silent) { ytPlayer.playVideo(); ytPlaying = true; $('ytMiniPlay').textContent = '⏸'; }
  }
  if (!silent) setStatus(on ? '背景音樂已開啟，古典音樂先暫停' : '背景已靜音，古典音樂恢復');
}
$('btnBgSound').onclick = () => { audio(); setBgSound(!bgSoundOn); };
$('bgVol').addEventListener('input', e => {
  if (bgPlayer && bgReady) bgPlayer.setVolume(+e.target.value);
});

/* ---------- YouTube music player (official iframe embed) ---------- */
let ytPlayer = null, ytReady = false, ytPending = null;
const YT_DEFAULT = 'https://www.youtube.com/playlist?list=PLcGkkXtask_fpbK9YXSzlJC4f0nGms1mI'; // HalidonMusic classical playlist
const YT_OLD_IVE = 'https://www.youtube.com/playlist?list=PLPhtNKiHTFyrqcqn1itKo8EoPDw4L0PhQ';
function parseYouTube(url) {
  if (!url) return null;
  url = String(url).trim();
  let m = url.match(/[?&]list=([A-Za-z0-9_-]+)/);
  const list = m ? m[1] : null;
  m = url.match(/(?:youtube\.com\/(?:watch\?[^#]*v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
  const video = m ? m[1] : null;
  if (!video && !list) return null;
  return { video, list };
}
function loadYouTube(url, autoplay) {
  const p = parseYouTube(url);
  if (!p) { setStatus('YouTube 連結看不懂，請貼影片或歌單網址'); return false; }
  localStorage.setItem('pikaV3Yt', url);
  $('ytUrl').value = url;
  $('ytFrameWrap').classList.add('on');
  $('ytMini').classList.add('on');
  const init = () => {
    if (ytPlayer && ytReady) {
      if (p.list) ytPlayer.loadPlaylist({ list: p.list, listType: 'playlist', index: 0 });
      else ytPlayer.loadVideoById(p.video);
      if (!autoplay) ytPlayer.pauseVideo();
      return;
    }
    ytPending = { p, autoplay };
    if (!window.YT) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(tag);
    }
  };
  init();
  setStatus('YouTube 音樂已載入');
  return true;
}
window.onYouTubeIframeAPIReady = function () {
  createBgPlayer();
  const pend = ytPending || { p: parseYouTube(localStorage.getItem('pikaV3Yt')), autoplay: false };
  if (!pend.p) return;
  ytPlayer = new YT.Player('ytPlayer', {
    width: '100%', height: '100%',
    videoId: pend.p.video || undefined,
    playerVars: Object.assign({ playsinline: 1, rel: 0 },
      pend.p.list ? { listType: 'playlist', list: pend.p.list } : {}),
    events: {
      onReady: e => {
        ytReady = true;
        e.target.setVolume(+$('ytVol').value);
        if (e.target.setShuffle) e.target.setShuffle($('ytShuffle').checked);
        if (pend.autoplay) e.target.playVideo();
      },
    },
  });
};
$('ytLoad').onclick = () => { audio(); loadYouTube($('ytUrl').value, true); };
$('ytClear').onclick = () => {
  localStorage.removeItem('pikaV3Yt'); $('ytUrl').value = '';
  if (ytPlayer && ytReady) ytPlayer.stopVideo();
  $('ytFrameWrap').classList.remove('on'); $('ytMini').classList.remove('on');
  setStatus('YouTube 音樂已清除');
};
$('ytPlay').onclick = () => { if (ytPlayer && ytReady) ytPlayer.playVideo(); else if ($('ytUrl').value) loadYouTube($('ytUrl').value, true); };
$('ytPause').onclick = () => { if (ytPlayer && ytReady) ytPlayer.pauseVideo(); };
$('ytNext').onclick = () => { if (ytPlayer && ytReady && ytPlayer.nextVideo) ytPlayer.nextVideo(); };
const ytVolSync = v => { $('ytVol').value = v; $('ytMiniVol').value = v;
  if (ytPlayer && ytReady) ytPlayer.setVolume(+v); };
$('ytVol').addEventListener('input', e => ytVolSync(e.target.value));
$('ytMiniVol').addEventListener('input', e => ytVolSync(e.target.value));
let ytPlaying = false;
$('ytMiniPlay').onclick = () => {
  if (!ytPlayer || !ytReady) return;
  ytPlaying = !ytPlaying;
  if (ytPlaying) ytPlayer.playVideo(); else ytPlayer.pauseVideo();
  $('ytMiniPlay').textContent = ytPlaying ? '⏸' : '▶';
};
$('ytMiniNext').onclick = () => $('ytNext').click();
$('ytMiniToggle').onclick = () => {
  const c = $('ytMiniCtl');
  c.style.display = c.style.display === 'none' ? 'inline-flex' : 'none';
};
/* restore last YouTube link (loaded paused; browser blocks autoplay) */
$('ytShuffle').onchange = e => {
  localStorage.setItem('pikaV3YtShuffle', e.target.checked ? '1' : '0');
  if (ytPlayer && ytReady && ytPlayer.setShuffle) ytPlayer.setShuffle(e.target.checked);
};
(function initYt() {
  const sh = localStorage.getItem('pikaV3YtShuffle');
  if (sh !== null) $('ytShuffle').checked = sh === '1';
  let saved = localStorage.getItem('pikaV3Yt') || YT_DEFAULT;
  if (saved === YT_OLD_IVE && !localStorage.getItem('pikaV3YtClassicalV38')) {
    saved = YT_DEFAULT; localStorage.setItem('pikaV3Yt', saved);
  }
  localStorage.setItem('pikaV3YtClassicalV38', '1');
  if (parseYouTube(saved)) { $('ytUrl').value = saved; loadYouTube(saved, false); }
  applyBackground();
})();

/* invite link / auto-reconnect on load */
(function init() {
  const q = new URLSearchParams(location.search);
  const saved = JSON.parse(sessionStorage.getItem('pikaV3Room') || 'null');
  if (q.get('room')) {
    $('roomCode').value = q.get('room').replace(/\D/g, '');
    setStatus('偵測到邀請房碼 ' + $('roomCode').value + '，輸入暱稱確認加入');
    openJoinDialog(false);
  } else if (saved && saved.code) {
    online.code = saved.code; online.token = saved.token;
    setStatus('偵測到未結束的房間 ' + saved.code + '，嘗試重連…');
    tryReconnect();
  }
  // headless screenshot scenes (only with ?shot=menu|start|stand|jump|dive|spike|score|win|online|mobile)
  const shot = q.get('shot');
  if (shot) {
    window.__shotScene = shot;
    const g = (shot === 'pk4' || shot === 'ready4')
      ? new Game({ seed: 42, winScore: 15, playerCount: 4, ai: [null, 'normal', 'normal', 'hard'] })
      : new Game({ seed: 42, winScore: 15 });
    if (g.playerCount === 4) setCourtW(576);
    const run = (inputsList) => inputsList.forEach(inp => g.step(inp));
    const idle = [{ x:0,y:0,p:0 }, { x:0,y:0,p:0 }];
    if (shot === 'start') { /* READY phase frame 0 */ }
    else if (shot === 'stand' || shot === 'mobile' || shot === 'online') {
      g.phase = 'play'; g.ball.x = 150; g.ball.y = 90; g.players[0].x = 108; g.players[1].x = 324;
      g.scores = [7, 5];
      if (shot === 'online') { window.__shotNames = ['師哥', '朋友']; window.__shotMarker = 0; }
      if (shot === 'mobile') { touchOn = true; applyTouchStyle(); }
    } else if (shot === 'jump') {
      g.phase = 'play'; g.ball.x = 130; g.ball.y = 70;
      run(Array.from({ length: 12 }, (_, i) => [{ x:1,y:i===0?-1:0,p:0 }, idle[1]]));
    } else if (shot === 'dive') {
      g.phase = 'play'; g.ball.x = 170; g.ball.y = 210;
      run(Array.from({ length: 7 }, (_, i) => [{ x:1,y:0,p:i===0?1:0 }, idle[1]]));
    } else if (shot === 'spike') {
      g.phase = 'play'; g.players[0].x = 150; g.players[0].y = 130; g.players[0].state = 2;
      g.players[1].x = 320; g.ball.x = 186; g.ball.y = 112; g.ball.isPowerHit = true;
      g.ball.prevX = 168; g.ball.prevY = 108; g.ball.prev2X = 150; g.ball.prev2Y = 104;
      g.ball.punch = { x: 186, y: 112, r: 12 }; g.scores = [12, 9];
    } else if (shot === 'score') {
      g.phase = 'point'; g.phaseFrame = 2; g.scores = [8, 5]; g.lastScorer = 0;
      g.ball.x = 330; g.ball.y = 252; g.ball.punch = { x: 330, y: 272, r: 14 };
      g.players[0].x = 140; g.players[1].x = 300; g.players[1].state = 4; g.players[1].divingDir = -1;
    } else if (shot === 'win') {
      g.phase = 'gameEnd'; g.phaseFrame = 60; g.scores = [15, 11]; g.winner = 0; g.gameEnded = true;
      g.players[0].x = 140; g.players[0].state = 5; g.players[0].frame = 2;
      g.players[1].x = 320; g.players[1].state = 6; g.players[1].frame = 3;
      g.ball.x = 300; g.ball.y = 252;
    }
    game = g; curSnap = g.snapshot(); prevSnap = curSnap;
    if (shot === 'pk4') {
      g.phase = 'play'; g.ball.x = 330; g.ball.y = 96; g.scores = [7, 5];
      window.__shotNames = ['師哥', '隊友', '朋友', '電腦4']; window.__shotMarker = 0;
    }
    if (shot === 'ready4') {
      online.side = 0; online.code = '123';
      updateRoomInfo({ code: '123', state: 'lobby', courtW: 576, settings: { winScore: 15, fps: 25 },
        players: [{ name: '師哥', ready: false, online: true, host: true },
                  { name: '阿明', ready: true, online: true },
                  { name: '電腦3', ready: true, online: true, isAI: true, difficulty: 'hard' },
                  null],
        rematch: [false, false, true, false] });
    }
    if (shot === 'ready') {
      online.side = 0; online.code = 'ABC123';
      updateRoomInfo({ code: 'ABC123', state: 'lobby', settings: { winScore: 15, fps: 25 },
        players: [{ name: '師哥', ready: false, online: true, host: true }, { name: '朋友', ready: true, online: true }],
        rematch: [false, false] });
    }
    if (shot !== 'menu') mode = 'shot'; else mode = 'shot';
    document.title = 'shot-' + shot;
  }
  window.__pika = { startLocal, get game() { return game; }, get mode() { return mode; },
                    setMode(m) { mode = m; }, drawScene, drawMenu, ctx, clouds,
                    setSnap(s) { curSnap = s; }, settings };
})();

// V4.0: dialogs close on backdrop click / close buttons / Esc
document.querySelectorAll('.drawer').forEach(d => {
  d.addEventListener('pointerdown', e => { if (e.target === d) goBack(d.id); });
});
document.querySelectorAll('[data-close-dialog]').forEach(b => {
  b.onclick = () => { const d = b.closest('.drawer'); if (d) goBack(d.id); };
});
/* V4.1 browser-back: close dialog / pause instead of leaving to login */
try { history.replaceState({ pika: 1 }, ''); history.pushState({ pika: 1 }, ''); } catch (e) {}
window.addEventListener('popstate', () => {
  const openId = DIALOGS.find(id => $(id) && $(id).classList.contains('open'));
  if (openId === 'pauseOverlay') { closePauseMenu(); setPausedUI(false); }
  else if (openId) goBack(openId);
  else if (mode !== 'menu' && online.roomState !== 'lobby') openPauseMenu();
  else if (online.roomState === 'lobby') { leaveOnline(); openModeDialog(); }
  try { history.pushState({ pika: 1 }, ''); } catch (e) {}
});
setBodyState();
