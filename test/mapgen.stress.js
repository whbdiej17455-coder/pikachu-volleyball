// 地圖可通行性壓力測試工具（獨立於 npm test）
// 用法：node test/mapgen.stress.js [seedCount=10000] [floors=100]
// 每 Seed 生成 floors 層所需列數（floorPx/gap 換算，取保守列數），
// 以實際物理模擬（Engine.validateMap 連續模擬帶落點）驗證安全主路線；
// 每 50 個 Seed 另做可達性圖 BFS 多層路徑驗證。
// 參數輪替涵蓋：簡單/普通/困難/最高難度起始樓層、1/6/10 人、平台速度倍率、
// 特殊平台比例倍率。輸出 JSON 摘要；失敗明細寫 test/mapgen-failures.json。
const fs = require('fs');
const path = require('path');
const Engine = require('../shared/engine.js');
const CFG = require('../shared/config.js');

const seedCount = +(process.argv[2] || 10000);
const floors = +(process.argv[3] || 100);
// 每層 96px、列距約 42-64px（平均約53）：182 列約覆蓋 100 層
const rowsPerSeed = Math.ceil(floors * CFG.floorPx / 53);
const floorStarts = [1, 20, 45, 75, 120];       // 新手/普通/進階~困難/極限/無限(最高)
const riseScales = [0.9, 1, 1.15];              // 不同平台速度
const weightsScales = [0.7, 1, 1.4];            // 不同特殊平台比例

const t0 = Date.now();
let unsolvable = 0, rowsChecked = 0, retries = 0, fallbacks = 0, chunkRegens = 0;
let graphChecked = 0, graphFails = 0, minGraphPath = Infinity;
const failures = [];
const thirds = [0, 0, 0];
const typeCounts = {};
let extraPlatforms = 0, maxRunSameDir = 0;

for (let i = 1; i <= seedCount; i++) {
  const seed = (i * 2654435761) >>> 0;
  const opts = {
    floor: floorStarts[i % floorStarts.length],
    playerCount: [1,2,3,4,5,6,7,8,9,10][i % 10],
    difficulty: ['easy','normal','hard'][i % 3],
    riseScale: riseScales[i % riseScales.length],
    weightsScale: weightsScales[i % weightsScales.length],
  };
  const m = Engine.generateMap(seed, rowsPerSeed, opts);
  const v = Engine.validateMap(m.rows);
  rowsChecked += v.continuous;
  retries += m.stats.rowRetries; fallbacks += m.stats.fallbacks; chunkRegens += m.stats.chunkRegens;
  if (!v.ok) {
    unsolvable++;
    const f = v.failures[0];
    failures.push({
      seed, opts, row: f.row, floor: f.floor, reason: f.reason,
      prevSafe: { type: f.prevSafe.type, x: f.prevSafe.x, w: f.prevSafe.w },
      safe: { type: f.safe.type, x: f.safe.x, w: f.safe.w },
      gap: Math.round((f.safe.y - f.prevSafe.y) * 10) / 10,
      rise: rowsRise(m, f.row),
      regenerate: 'node -e "const E=require(\'./shared/engine.js\');console.log(E.validateMap(E.generateMap(' + seed + ',' + rowsPerSeed + ',' + JSON.stringify(opts) + ').rows))"',
    });
  }
  if (i % 50 === 0) {
    graphChecked++;
    const gv = Engine.validateMap(m.rows.slice(0, 61), { graph: true });
    minGraphPath = Math.min(minGraphPath, gv.graphPath);
    if (!gv.ok || gv.graphPath < 8) graphFails++; // 平台加寬25%後可跳列、最短路徑變短屬正常（2026-12-25實測min=9）
  }
  let lastDir = 0, run = 0, prevCx = null;
  for (const r of m.rows.slice(1)) {
    const cx = r.safe.x + r.safe.w / 2;
    thirds[Math.min(2, Math.floor(cx / (CFG.world.w / 3)))]++;
    extraPlatforms += r.platforms.length - 1;
    for (const p of r.platforms) typeCounts[p.type] = (typeCounts[p.type] || 0) + 1;
    if (prevCx != null) {
      const dir = Math.sign(cx - prevCx);
      run = dir !== 0 && dir === lastDir ? run + 1 : 1;
      lastDir = dir;
      if (run > maxRunSameDir) maxRunSameDir = run;
    }
    prevCx = cx;
  }
  if (i % 2000 === 0) console.error(`...${i}/${seedCount} seeds, ${((Date.now() - t0) / 1000).toFixed(1)}s, unsolvable=${unsolvable}`);
}
function rowsRise(m, row) { return m.rows[row] ? m.rows[row].rise : null; }

const summary = {
  seeds: seedCount, floorsPerSeed: floors, rowsPerSeed,
  totalRowsGenerated: seedCount * rowsPerSeed, rowsValidated: rowsChecked,
  unsolvableMaps: unsolvable, graphChecked, graphFails, minGraphPath,
  rowRetries: retries, fallbacks, chunkRegens,
  safeThirds: thirds, extraPlatforms, singlePerRow: extraPlatforms === 0, typeCounts, maxRunSameDir,
  elapsedSec: Math.round((Date.now() - t0) / 100) / 10,
};
fs.writeFileSync(path.join(__dirname, 'mapgen-failures.json'), JSON.stringify(failures, null, 1));
console.log(JSON.stringify(summary, null, 1));
process.exit(unsolvable || graphFails || extraPlatforms ? 1 : 0);
