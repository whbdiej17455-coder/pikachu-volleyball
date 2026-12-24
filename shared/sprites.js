// 《東和下樓梯》角色像素美術（clean-room 自行繪製，非原版素材）
// 14x17 像素圖逐影格定義；C=角色主色 c=深色 L=亮色 S=膚色 K=描邊 P=褲子 B=鞋 W=白
(function (root, factory) { if (typeof module === 'object' && module.exports) module.exports = factory(); else root.DHSprites = factory(); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const BASE = [
    '....KKKKKK....',
    '...KHHHHHHK...',
    '..KHCCCCCC HK..'.replace(' ',''),
    '..KSSSSSSSSK..',
    '..KSKSSSSKSK..',
    '..KSSSSSSSSK..',
    '...KSSKKSSK...',
    '....KSSSSK....',
    '...KCCCCCCK...',
    '..KCKCCCCKCK..',
    '..KSKCCCCKSK..',
    '....KCCCCK....',
    '....KPPPPK....',
    '....KPPPPK....',
    '....KP..PK....',
    '....KP..PK....',
    '...KBB..BBK...',
  ];
  function variant(rows) { // rows: {index: string}
    const out = BASE.slice();
    for (const i in rows) out[i] = rows[i];
    return out;
  }
  const EYES_X = '..KSKSSSSKSK..'.replace(/K/g, (m, off) => off === 4 || off === 9 ? 'K' : m);
  const FRAMES = {
    idle: [
      BASE,
      variant({ 8: '...KCCCCCCK...', 9: '..KCKCCCCKCK..', 12: '....KPPPPK....', 16: '...KBB..BBK...' }),
    ],
    walk: [ // 向右走（向左以鏡像呈現，腳底/碰撞一致）
      variant({ 9: '...KCCCCKCK...', 10: '..KSKCCCCK....', 13: '...KPP..PPK...', 14: '..KP....PK....', 15: '..KP.....PK...', 16: '.KBB.....BBK..' }),
      variant({ 9: '..KCKCCCCK....', 10: '....KCCCCKSK..', 13: '....KPPPPK....', 14: '.....KPPK.....', 15: '.....KP.PK....', 16: '....KBB.BBK...' }),
      variant({ 9: '..KCKCCCCK....', 10: '....KCCCCKSK..', 13: '...KPP..PPK...', 14: '....PK..KP....', 15: '...PK....KP...', 16: '..KBB....BBK..' }),
      variant({ 9: '...KCCCCKCK...', 10: '..KSKCCCCK....', 13: '....KPPPPK....', 14: '.....KPPK.....', 15: '....KP..PK....', 16: '...KBB..BBK...' }),
    ],
    run: [
      variant({ 3: '..KSSSSSSSSK..', 9: '..KCKCCCCK....', 10: '.KSKCCCCK.....', 12: '...KPPPPK.....', 13: '..KPP..PPK....', 14: '.KP.....PK....', 15: 'KP.......PK...', 16: 'KBB.......BBK.' }),
      variant({ 9: '....KCCCCKCK..', 10: '.....KCCCCKSK.', 12: '....KPPPPK....', 13: '.....KPPK.....', 14: '....KP..PK....', 15: '...KP....PK...', 16: '..KBB....BBK..' }),
      variant({ 9: '..KCKCCCCK....', 10: '.KSKCCCCK.....', 12: '...KPPPPK.....', 13: '....KPP.PPK...', 14: '.....PK..KP...', 15: '....PK....KP..', 16: '...KBB....BBK.' }),
      variant({ 9: '....KCCCCKCK..', 10: '.....KCCCCKSK.', 12: '....KPPPPK....', 13: '.....KPPK.....', 14: '....KP..PK....', 15: '...KP....PK...', 16: '..KBB....BBK..' }),
    ],
    fall: [
      variant({ 9: '.KCKCCCCCCKCK.', 10: 'KSK.KCCCCK.KSK', 13: '...KPP..PPK...', 14: '..KP....PK....', 15: '..KP....PK....', 16: '.KBB....BBK...' }),
      variant({ 9: '.KCKCCCCCCKCK.', 10: 'KSK.KCCCCK.KSK', 13: '....KPPPPK....', 14: '...KP....PK...', 15: '..KP......PK..', 16: '.KBB......BBK.' }),
    ],
    land: [ // 落地壓縮
      variant({ 7: '....KSSSSK....', 8: '..KCCCCCCCCK..', 9: '.KCKCCCCCCKCK.', 10: '.KSKCCCCCCKSK.', 11: '...KCCCCCCK...', 12: '...KPPPPPPK...', 13: '..KPP....PPK..', 14: '..KP......PK..', 15: '..KP......PK..', 16: '.KBB......BBK.' }),
      BASE,
    ],
    bounce: [ // 彈簧彈起：身體伸展、手臂上舉
      variant({ 8: '.KSKCCCCCCKSK.', 9: '..KCKCCCCKCK..', 10: '...KCCCCCCK...', 12: '....KPPPPK....', 13: '....KPPPPK....', 14: '.....KPPK.....', 15: '.....KPPK.....', 16: '....KBBBBK....' }),
      variant({ 8: '.KSKCCCCCCKSK.', 9: '..KCKCCCCKCK..', 10: '...KCCCCCCK...', 13: '...KPP..PPK...', 14: '...KP....PK...', 15: '...KP....PK...', 16: '..KBB....BBK..' }),
    ],
    hurt: [
      variant({ 4: '..KSKSKKSKSK..', 6: '...KSKKKK SK..'.replace(' ', 'S'), 9: '.KCKCCCCCCKCK.', 10: 'KSK.KCCCCK.KSK' }),
      variant({ 4: '..KSKSKKSKSK..', 6: '...KSSKKSSK...', 9: '..KCKCCCCKCK..', 10: '..KSKCCCCKSK..' }),
    ],
    heal: [
      variant({ 0: '..W.KKKKKK.W..', 4: '..KSKKSSKKSK..', 6: '...KSSKKSSK...', 9: '.KCKCCCCCCKCK.', 10: '..KSKCCCCKSK..' }),
      variant({ 0: '....KKKKKK..W.', 4: '..KSKKSSKKSK..', 9: '..KCKCCCCKCK..', 10: '.KSKCCCCCCKSK.' }),
    ],
    death: [ // 倒地
      [
        '..............',
        '..............',
        '..............',
        '..............',
        '..............',
        '..............',
        '..............',
        '..............',
        '..............',
        '..............',
        '..............',
        '...KKKKKK.....',
        '..KCCCCCCK....',
        '.KSSSSSSSSK...',
        '.KSKSSSSKSKKK.',
        '.KSSSSSSSSKPPK',
        '..KKKKKKKKBBK.',
      ],
      [
        '..............',
        '..............',
        '..............',
        '..............',
        '..............',
        '..............',
        '..............',
        '..............',
        '..............',
        '..............',
        '..............',
        '..............',
        '...KKKKKK.....',
        '..KCCCCCCK....',
        '.KSSSSSSSSK...',
        '.KSKSKKSKSKKK.',
        '.KSSSSSSSSKBBK',
      ],
    ],
    win: [
      variant({ 8: '.KSKCCCCCCKSK.', 9: '..KCKCCCCKCK..', 10: '...KCCCCCCK...', 13: '...KPP..PPK...', 14: '..KP....PK....', 15: '..KP....PK....', 16: '.KBB....BBK...' }),
      variant({ 8: '..KSKCCCCKSK..', 9: '...KCKCCKCK...', 10: '....KCCCCK....', 12: '....KPPPPK....', 13: '....KPPPPK....', 14: '....KP..PK....', 15: '....KP..PK....', 16: '...KBB..BBK...' }),
    ],
    lose: [
      variant({ 4: '..KSKKSSKKSK..', 6: '...KSKKKK SK..'.replace(' ', 'S'), 8: '...KCCCCCCK...', 9: '...KCCCCCCK...', 10: '..KSKCCCCKSK..', 12: '....KPPPPK....' }),
      variant({ 4: '..KSKKSSKKSK..', 6: '...KSSKKSSK...', 9: '...KCCCCCCK...', 10: '..KSKCCCCKSK..' }),
    ],
  };
  const ACTIONS = Object.keys(FRAMES);
  // 大頭小身體造型（6 款，sprite 在 public/assets/chars/<style>/<pose>.png，128x128、朝右、腳底對齊底邊）
  // 下樓梯 11 動作對應排球姿勢；缺的姿勢以對應+渲染特效調整（非新生成，誠實標示）：
  // fall=jump 雙手上舉驚慌下墜+速度線、hurt=lose 低頭+紅閃震動、heal=win 舉手+閃光、
  // land=idle+落地壓縮、run=walk 循環加速+前傾、death=down 倒地、lose=lose 沮喪。
  const BIG_POSES = {
    idle: ['idle'], walk: ['walk1', 'walk2'], run: ['walk1', 'walk2'],
    fall: ['jump'], land: ['idle'], bounce: ['power'],
    hurt: ['lose'], heal: ['win'], death: ['down'], win: ['win'], lose: ['lose'],
  };
  function palette(charDef) {
    return { K: '#1a1a2e', S: '#ffd9b3', C: charDef.main, c: charDef.dark, L: charDef.light, P: '#334155', H: '#6b4423', B: '#7c2d12', W: '#ffffff' };
  }
  // 瀏覽器端：把影格渲染到離屏 canvas（像素圖集），回傳 {action: [canvas...]}
  function buildSheets(charDef, scale) {
    scale = scale || 2;
    const pal = palette(charDef);
    const sheets = {};
    for (const action of ACTIONS) {
      sheets[action] = FRAMES[action].map(rows => {
        const cv = document.createElement('canvas');
        cv.width = 14 * scale; cv.height = 17 * scale;
        const ctx = cv.getContext('2d');
        rows.forEach((row, y) => {
          for (let x = 0; x < row.length; x++) {
            const c = pal[row[x]];
            if (c) { ctx.fillStyle = c; ctx.fillRect(x * scale, y * scale, scale, scale); }
          }
        });
        return cv;
      });
    }
    return sheets;
  }
  return { FRAMES, ACTIONS, BASE, palette, buildSheets, BIG_POSES, W: 14, H: 17 };
});
