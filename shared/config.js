// 《東和下樓梯》集中設定檔 — 所有物理/生命/難度參數只放這裡（clean-room 自行調校，非原版參數）
(function (root, factory) { if (typeof module === 'object' && module.exports) module.exports = factory(); else root.DHConfig = factory(); })(typeof self !== 'undefined' ? self : this, function () {
  const cfg = {
    world: { w: 384, h: 512, wall: 16, ceilingH: 30 },
    tickHz: 60,
    player: { w: 18, h: 26, maxHp: 12, startHp: 12 },
    physics: {
      gravity: 0.50,          // px/tick^2
      maxFall: 9.5,           // px/tick
      moveAccel: 0.75,        // px/tick^2
      moveDecel: 0.95,
      maxMove: 3.3,           // px/tick (~198 px/s，與捲速成比例校準）
      airControl: 0.90,
      springVy: -8.7,       // 彈簧初速（2026-12-25 調降：跳高126.5→71.4px約1.3列、滯空0.77→0.57s，不必然撞頂刺）
      spikeBounceVy: -4.8,
      conveyorSpeed: 1.5,    // px/tick
      invincibleTicks: 90,    // 受傷無敵 1.5 秒（含閃爍），避免被同一平台頂著連續扣血
      fragileTicks: 26,       // 舊易碎倒數（保留相容；原版無易碎，生成已移除）
      flipTicks: 20,          // 旋轉地板翻轉倒數 (~0.33s，2026-12-25 由32tick調快；中心走到邊緣約14tick，仍有反應餘裕）
      flipRestoreTicks: 75,   // 旋轉地板翻完後恢復 tick（10人共用：後到玩家仍有路線）
    },
    hp: { normalHeal: 1, spikeDamage: 5, ceilingDamage: 5 },
    platform: { h: 10, minW: 65, maxW: 100, gapMin: 44, gapMax: 62 }, // 寬度2026-12-25使用者要求加長約1/4（+25%）
    // 原版三難度（簡單/普通/困難）：改變地板出現模式與捲速；樓層越深捲速漸增（公開研究校準，精確值待原版實測）
    difficulties: {
      easy:   { id:'easy',   name:'簡單', baseRise:1.45, risePerFloor:0.004, maxRise:2.30, wMin:78, wMax:100, gap:[42,54], weights:{normal:70,spike:4,spring:6,convL:7,convR:7,flip:4} },
      normal: { id:'normal', name:'普通', baseRise:1.85, risePerFloor:0.005, maxRise:2.90, wMin:70, wMax:93, gap:[46,60], weights:{normal:62,spike:6,spring:7,convL:9,convR:9,flip:5} },
      hard:   { id:'hard',   name:'困難', baseRise:2.35, risePerFloor:0.006, maxRise:3.50, wMin:63, wMax:85, gap:[48,64], weights:{normal:54,spike:9,spring:8,convL:10,convR:10,flip:7} },
    },
    defaultDifficulty: 'normal',
    // 開局捲速漸進（2026-12-25 使用者回報：一開始下降太快、起始平台來不及逃走）。
    // 開局以 startFactor 倍捲速起步，ticks 內 smoothstep 平順加速到該難度正常捲速；
    // 之後樓層漸增不變。重賽新建 game 自動重新 ramp。可微調：ticks 240~480、startFactor 0.2~0.45。
    startRamp: { ticks: 360, startFactor: 0.30 },
    floorPx: 96, // 每捲動 96px = 1 層：普通 111px/s 約 1.16 層/秒（參考站節奏校準 2026-12-25）
    // 可選人物：經典原版人物（10 配色依席位）+ 19 款自訂並存（師哥/東和像素已移除）。
    // 只有外觀不同，碰撞/物理/能力完全相同；像素款配色依席位（characters）區分。
    styles: [
      { id: 'classic', name: '經典人物', icon: '🟨', main: '#f7c948' },
      { id: 'helmet', name: '安全帽哥', icon: '⛑️', main: '#f7c948' },
      { id: 'monkey', name: '刺青猴',   icon: '🐵', main: '#d6a05a' },
      { id: 'scared', name: '驚嚇哥',   icon: '😱', main: '#94a3b8' },
      { id: 'banana', name: '香蕉狗',   icon: '🍌', main: '#facc15' },
      { id: 'shirt',  name: '襯衫哥',   icon: '👔', main: '#60a5fa' },
      { id: 'vest',   name: '背心哥',   icon: '🦺', main: '#5b7a6a' },
      { id: 'hero',   name: '英雄小子', icon: '🦸', main: '#ef4444' },
      { id: 'sailor', name: '美少女哥', icon: '🎀', main: '#3b82f6' },
      { id: 'rabbit', name: '機長兔',   icon: '🐰', main: '#f59e0b' },
      { id: 'round',  name: '圓圓哥',   icon: '🚬', main: '#38bdf8' },
      { id: 'muscle', name: '肌肉哥',   icon: '💪', main: '#f472b6' },
      { id: 'sonka',  name: 'Sonka',    icon: '🌸', main: '#f9a8d4' },
      { id: 'ten',    name: '10哥',     icon: '🎩', main: '#334155' },
      { id: 'patrick', name: '派大星哥', icon: '⭐', main: '#fb7185' },
      { id: 'xmaspika', name: '聖誕皮卡', icon: '🎄', main: '#facc15' },
      { id: 'coolpatrick', name: '酷派大星', icon: '🕶️', main: '#fb923c' },
      { id: 'vestuncle', name: '背心阿民', icon: '🦺', main: '#f97316' },
      { id: 'api', name: '阿皮', icon: '🐱', main: '#9ca3af' },
      { id: 'breadthief', name: '麵包小偷', icon: '🍞', main: '#d97706' },
    ],
    defaultStyle: 'classic',
    // 經典人物 10 配色（1P 黃、2P 綠為原版，其餘 8 色擴充）
    characters: [
      { id: 0, name: '1P 黃', main: '#f7c948', dark: '#c98f12', light: '#ffe08a' },
      { id: 1, name: '2P 綠', main: '#22c55e', dark: '#15803d', light: '#86efac' },
      { id: 2, name: '3P 紅', main: '#ef4444', dark: '#b91c1c', light: '#fca5a5' },
      { id: 3, name: '4P 藍', main: '#3b82f6', dark: '#1d4ed8', light: '#93c5fd' },
      { id: 4, name: '5P 紫', main: '#a855f7', dark: '#7e22ce', light: '#d8b4fe' },
      { id: 5, name: '6P 橘', main: '#f97316', dark: '#c2410c', light: '#fdba74' },
      { id: 6, name: '7P 粉', main: '#ec4899', dark: '#be185d', light: '#f9a8d4' },
      { id: 7, name: '8P 青', main: '#06b6d4', dark: '#0e7490', light: '#67e8f9' },
      { id: 8, name: '9P 白', main: '#e5e7eb', dark: '#9ca3af', light: '#ffffff' },
      { id: 9, name: '10P 棕', main: '#b45309', dark: '#78350f', light: '#fbbf24' },
    ],
  };
  cfg.isStyle = id => cfg.styles.some(s => s.id === id);
  cfg.styleOf = id => cfg.styles.find(s => s.id === id) || cfg.styles[0];
  // 造型值清洗：合法造型原樣保留；舊選擇 shige/pixel/數字/非法值一律 fallback 預設經典人物
  cfg.sanitizeStyle = v => (cfg.isStyle(v) ? v : cfg.defaultStyle);
  cfg.isDifficulty = id => !!cfg.difficulties[id];
  cfg.sanitizeDifficulty = id => cfg.isDifficulty(id) ? id : cfg.defaultDifficulty;
  return cfg;
});
