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
      fragileTicks: 26,       // 易碎平台踩踏後崩塌倒數 (~0.43s)
    },
    hp: { normalHeal: 1, spikeDamage: 5, ceilingDamage: 5 },
    platform: { h: 12, minW: 64, maxW: 96, gapMin: 58, gapMax: 82 },
    // 難度分段：依樓層調整上升速度/寬度/間距/特殊平台比例
    difficulty: [
      { until: 10,  name: '新手', rise: 0.85, wMin: 84, wMax: 96, gap: [56, 68], weights: { normal: 62, spike: 6,  fragile: 6,  spring: 8,  convL: 9,  convR: 9 } },
      { until: 30,  name: '普通', rise: 1.05, wMin: 76, wMax: 92, gap: [58, 74], weights: { normal: 50, spike: 12, fragile: 10, spring: 8,  convL: 10, convR: 10 } },
      { until: 50,  name: '進階', rise: 1.28, wMin: 70, wMax: 88, gap: [60, 78], weights: { normal: 42, spike: 16, fragile: 13, spring: 8,  convL: 10.5, convR: 10.5 } },
      { until: 80,  name: '困難', rise: 1.52, wMin: 66, wMax: 84, gap: [62, 82], weights: { normal: 36, spike: 19, fragile: 15, spring: 8,  convL: 11, convR: 11 } },
      { until: 100, name: '極限', rise: 1.78, wMin: 64, wMax: 80, gap: [64, 84], weights: { normal: 32, spike: 22, fragile: 16, spring: 8,  convL: 11, convR: 11 } },
      { until: Infinity, name: '無限', rise: 2.0, wMin: 64, wMax: 80, gap: [64, 86], weights: { normal: 30, spike: 24, fragile: 16, spring: 8, convL: 11, convR: 11 } },
    ],
    floorPx: 256, // 每下降 256px 捲動 = 1 層（B1 起）
    // 可選人物造型（比照師哥沙灘排球 V4.2）：6 款大頭小身體 + 東和像素。
    // 只有外觀不同，碰撞/物理/能力完全相同；像素款配色依席位（characters）區分。
    styles: [
      { id: 'shige',  name: '師哥',     icon: '🧑', main: '#38bdf8' },
      { id: 'helmet', name: '安全帽哥', icon: '⛑️', main: '#f7c948' },
      { id: 'monkey', name: '刺青猴',   icon: '🐵', main: '#d6a05a' },
      { id: 'scared', name: '驚嚇哥',   icon: '😱', main: '#94a3b8' },
      { id: 'banana', name: '香蕉狗',   icon: '🍌', main: '#facc15' },
      { id: 'shirt',  name: '襯衫哥',   icon: '👔', main: '#60a5fa' },
      { id: 'pixel',  name: '東和像素', icon: '🎮', main: '#a855f7' },
    ],
    defaultStyle: 'shige',
    // 像素角色 6 配色（黃藍紅綠紫橘，依席位 1P~6P）
    characters: [
      { id: 0, name: '1P 黃', main: '#f7c948', dark: '#c98f12', light: '#ffe08a' },
      { id: 1, name: '2P 藍', main: '#3b82f6', dark: '#1d4ed8', light: '#93c5fd' },
      { id: 2, name: '3P 紅', main: '#ef4444', dark: '#b91c1c', light: '#fca5a5' },
      { id: 3, name: '4P 綠', main: '#22c55e', dark: '#15803d', light: '#86efac' },
      { id: 4, name: '5P 紫', main: '#a855f7', dark: '#7e22ce', light: '#d8b4fe' },
      { id: 5, name: '6P 橘', main: '#f97316', dark: '#c2410c', light: '#fdba74' },
    ],
  };
  cfg.isStyle = id => cfg.styles.some(s => s.id === id);
  cfg.styleOf = id => cfg.styles.find(s => s.id === id) || cfg.styles[0];
  // 造型值清洗：合法造型原樣保留；舊版數字（像素配色索引）轉像素款；其餘非法值回預設款
  cfg.sanitizeStyle = v => (typeof v === 'number' ? 'pixel' : (cfg.isStyle(v) ? v : cfg.defaultStyle));
  return cfg;
});
