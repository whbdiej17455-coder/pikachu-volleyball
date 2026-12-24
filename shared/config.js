// 《東和下樓梯》集中設定檔 — 所有物理/生命/難度參數只放這裡（clean-room 自行調校，非原版參數）
(function (root, factory) { if (typeof module === 'object' && module.exports) module.exports = factory(); else root.DHConfig = factory(); })(typeof self !== 'undefined' ? self : this, function () {
  const cfg = {
    world: { w: 384, h: 512, wall: 16, ceilingH: 30 },
    tickHz: 60,
    player: { w: 24, h: 32, maxHp: 12, startHp: 12 },
    physics: {
      gravity: 0.35,          // px/tick^2
      maxFall: 7.5,           // px/tick
      moveAccel: 0.55,        // px/tick^2
      moveDecel: 0.7,
      maxMove: 2.7,           // px/tick (~162 px/s)
      airControl: 0.85,
      springVy: -9.6,
      spikeBounceVy: -4.2,
      conveyorSpeed: 1.25,    // px/tick
      invincibleTicks: 90,    // 受傷無敵 1.5 秒（含閃爍），避免被同一平台頂著連續扣血
      fragileTicks: 26,       // 舊易碎倒數（保留相容；原版無易碎，生成已移除）
      flipTicks: 36,          // 旋轉地板踩踏後翻轉倒數 (~0.6s，站上後有機會離開）
    },
    hp: { normalHeal: 1, spikeDamage: 5, ceilingDamage: 5 },
    platform: { h: 12, minW: 64, maxW: 96, gapMin: 58, gapMax: 82 },
    // 原版三難度（簡單/普通/困難）：改變地板出現模式與捲速；樓層越深捲速漸增（公開研究校準，精確值待原版實測）
    difficulties: {
      easy:   { id:'easy',   name:'簡單', baseRise:0.80, risePerFloor:0.006, maxRise:1.55, wMin:80, wMax:96, gap:[54,68], extraProb:0.40, weights:{normal:58,spike:6,spring:8,convL:9,convR:9,flip:5} },
      normal: { id:'normal', name:'普通', baseRise:1.00, risePerFloor:0.008, maxRise:1.90, wMin:74, wMax:92, gap:[58,76], extraProb:0.60, weights:{normal:45,spike:12,spring:8,convL:10,convR:10,flip:7} },
      hard:   { id:'hard',   name:'困難', baseRise:1.25, risePerFloor:0.010, maxRise:2.20, wMin:66, wMax:86, gap:[60,82], extraProb:0.80, weights:{normal:34,spike:18,spring:8,convL:11,convR:11,flip:9} },
    },
    defaultDifficulty: 'normal',
    floorPx: 256, // 每下降 256px 捲動 = 1 層（B1 起）
    // 可選人物：經典原版人物（10 配色依席位）+ 14 款大頭小身體並存（師哥/東和像素已移除）。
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
