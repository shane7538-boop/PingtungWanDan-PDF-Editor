/* #476 測量單位/校準/Shift 吸附與鎖方向：核心邏輯測試 */
const assert = require('assert');
const M = require('../src/measure-core.js');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const near = (a, b, eps) => Math.abs(a - b) < (eps || 1e-9);

/* 單位清單與正規化：mm/cm/m/inch/ft/yd/pt，預設 mm */
ok(JSON.stringify(M.UNITS) === '["mm","cm","m","in","ft","yd","pt"]', 'units list');
ok(M.normalizeUnit('inch') === 'in' && M.unitLabel('in') === 'inch', 'inch alias');
ok(M.normalizeUnit('bogus') === 'mm' && M.normalizeUnit(undefined) === 'mm', 'default mm');
ok(M.normalizeUnit('pt') === 'pt', 'pt kept when chosen');

/* 實際尺寸換算：72 pt = 25.4 mm = 1 inch = 2.54 cm */
ok(near(M.convert(72, M.ACTUAL_MM_PER_PT, 'mm'), 25.4), '72pt=25.4mm');
ok(near(M.convert(72, M.ACTUAL_MM_PER_PT, 'in'), 1), '72pt=1inch');
ok(near(M.convert(72, M.ACTUAL_MM_PER_PT, 'cm'), 2.54), '72pt=2.54cm');
ok(near(M.convert(864, M.ACTUAL_MM_PER_PT, 'ft'), 1), '864pt=1ft');
ok(near(M.convert(2592, M.ACTUAL_MM_PER_PT, 'yd'), 1), '2592pt=1yd');
ok(near(M.convert(72 / 0.0254, M.ACTUAL_MM_PER_PT, 'm'), 1, 1e-6), 'm conversion');
ok(near(M.convert(100, M.ACTUAL_MM_PER_PT, 'pt'), 100), 'pt identity');
/* 面積平方：72x72 pt² = 6.4516 cm² */
ok(near(M.convert(72 * 72, M.ACTUAL_MM_PER_PT, 'cm', true), 6.4516, 1e-9), 'area cm2');

/* 已知長度校準：230.4 pt = 4066.6 mm（Issue 實測比例 1pt=17.65mm） */
const cal = M.knownToMmPerPt(230.4, 4066.6, 'mm');
ok(near(cal, 17.65, 0.01), 'known calibration 17.65mm/pt: ' + cal);
ok(near(M.convert(230.4, cal, 'mm'), 4066.6, 1e-6), 'calibrated distance back');
ok(near(M.convert(230.4, cal, 'm'), 4.0666, 1e-9), 'calibrated to m');
/* 已知長度用英制填：100 pt = 10 inch → 1pt = 2.54mm */
ok(near(M.knownToMmPerPt(100, 10, 'in'), 2.54), 'known inch calibration');
/* 舊填法直接填 1pt=17.65mm 與已知長度等效 */
ok(near(M.directToMmPerPt(17.65, 'mm'), 17.65), 'direct calibration');
ok(near(M.mmPerPtToUnit(17.65, 'cm'), 1.765), 'mmPerPt to cm');
/* 不合法輸入回 null，不產生假比例 */
ok(M.knownToMmPerPt(0, 10, 'mm') === null, 'known zero pt null');
ok(M.knownToMmPerPt(100, -5, 'mm') === null, 'known negative null');
ok(M.knownToMmPerPt('x', 10, 'mm') === null, 'known NaN null');
ok(M.directToMmPerPt(0, 'mm') === null, 'direct zero null');

/* 原始值：距離/周長（含閉合段）/面積/半徑/角度 */
ok(M.rawValue('measureDist', [[0, 0], [30, 40]]).pt === 50, 'distance 3-4-5');
ok(M.rawValue('measurePerim', [[0, 0], [100, 0], [100, 50], [0, 50]]).pt === 300,
  'perimeter includes closing segment');
ok(M.rawValue('measureArea', [[0, 0], [100, 0], [100, 50], [0, 50]]).pt === 5000, 'area pt2');
const rad = M.rawValue('measureRadius', [[0, 0], [30, 40]]);
ok(rad.pt === 50 && rad.diameterPt === 100, 'radius/diameter pt');
ok(near(M.rawValue('measureAngle', [[100, 0], [0, 0], [0, 100]]).angle, 90), 'angle 90');
ok(M.calibrationPt('measureDist', [[0, 0], [30, 40]]) === 50, 'calibration pt dist');
ok(M.calibrationPt('measureRadius', [[0, 0], [30, 40]]) === 100, 'calibration pt diameter');
ok(M.calibrationPt('measureArea', [[0, 0], [1, 0], [1, 1]]) === null, 'calibration pt area null');
ok(M.calibrationPt('measureAngle', [[1, 0], [0, 0], [0, 1]]) === null, 'calibration pt angle null');

/* 標籤：同一單位與比例同步距離/周長/面積/半徑，角度維持 ° */
ok(M.label('measureDist', [[0, 0], [72, 0]], M.ACTUAL_MM_PER_PT, 'mm', 1) === '距離 25.4 mm', 'label dist mm');
ok(M.label('measureDist', [[0, 0], [72, 0]], M.ACTUAL_MM_PER_PT, 'in', 2) === '距離 1.00 inch', 'label dist inch');
ok(M.label('measurePerim', [[0, 0], [72, 0], [72, 72], [0, 72]], M.ACTUAL_MM_PER_PT, 'mm', 1) === '周長 101.6 mm', 'label perim');
ok(M.label('measureArea', [[0, 0], [72, 0], [72, 72], [0, 72]], M.ACTUAL_MM_PER_PT, 'cm', 2) === '面積 6.45 cm²', 'label area squared');
ok(M.label('measureRadius', [[0, 0], [72, 0]], M.ACTUAL_MM_PER_PT, 'mm', 1) === '半徑 25.4 / 直徑 50.8 mm', 'label radius');
ok(M.label('measureAngle', [[100, 0], [0, 0], [0, 100]], 17.65, 'ft', 1) === '角度 90.0°', 'label angle ignores unit/scale');
ok(M.label('measureDist', [[0, 0], [100, 0]], 17.65, 'mm', 1) === '距離 1765.0 mm', 'label calibrated');

/* Shift 拉線吸附：水平/垂直/45°（含反向同組），長度不變 */
let s = M.snapPoint([0, 0], [100, 10]);
ok(s.angle === 0 && near(s.point[1], 0) && near(Math.hypot(s.point[0], s.point[1]), Math.hypot(100, 10)), 'snap horizontal');
s = M.snapPoint([0, 0], [8, 100]);
ok(s.angle === 90 && near(s.point[0], 0), 'snap vertical');
s = M.snapPoint([0, 0], [100, 80]);
ok(s.angle === 45 && near(s.point[0], s.point[1]), 'snap 45');
s = M.snapPoint([0, 0], [-100, 80]);
ok(s.angle === 135 && near(s.point[0], -s.point[1]), 'snap 135');
s = M.snapPoint([50, 50], [-50, 58]);
ok(s.angle === 0 && near(s.point[1], 50) && s.point[0] < 50, 'snap reverse horizontal');
s = M.snapPoint([0, 0], [-10, -100]);
ok(s.angle === 90 && near(s.point[0], 0) && s.point[1] < 0, 'snap reverse vertical');
s = M.snapPoint([10, 10], [10, 10]);
ok(s.point[0] === 10 && s.point[1] === 10, 'snap zero length');

/* Shift 拖移鎖方向：主方向判定 */
ok(M.pickAxis([30, 10]) === 'h', 'pick horizontal');
ok(M.pickAxis([10, -30]) === 'v', 'pick vertical');
ok(M.pickAxis([1, 1]) === null, 'pick below threshold');
/* 拖移序列：先水平拖得多→鎖水平，小幅垂直分量被吃掉不切換 */
let lock = M.createDragLock([0, 0]);
let d = M.dragLockDelta(lock, [30, 10], true);
ok(d[0] === 30 && d[1] === 0, 'lock h first delta');
d = M.dragLockDelta(lock, [40, 14], true);
ok(d[0] === 10 && d[1] === 0 && lock.axis === 'h', 'lock h ignores small vertical');
/* 同一次拖曳改往垂直主導移動累積達門檻→切換鎖垂直，以當下為新基準不跳位 */
d = M.dragLockDelta(lock, [40, 18], true);
ok(d[0] === 0 && d[1] === 0 && lock.axis === 'h', 'turn accumulating below switch threshold');
d = M.dragLockDelta(lock, [40, 22], true);
ok(d[0] === 0 && d[1] === 0 && lock.axis === 'v', 'switch to vertical at threshold, no jump');
d = M.dragLockDelta(lock, [45, 42], true);
ok(d[0] === 0 && d[1] === 20, 'after switch moves vertical only');
/* 再改往水平主導→切回鎖水平（先左移再上移、不用放開重來的反向亦然） */
d = M.dragLockDelta(lock, [49, 42], true);
ok(lock.axis === 'v', 'turn back accumulating');
d = M.dragLockDelta(lock, [53, 42], true);
ok(d[0] === 0 && d[1] === 0 && lock.axis === 'h', 'switch back to horizontal, no jump');
d = M.dragLockDelta(lock, [73, 47], true);
ok(d[0] === 20 && d[1] === 0, 'after switch back moves horizontal only');
/* 抖動/斜向不誤切：垂直累積未達門檻就回到水平主導，累積清掉 */
lock = M.createDragLock([0, 0]);
M.dragLockDelta(lock, [30, 0], true);
M.dragLockDelta(lock, [30, 5], true);
d = M.dragLockDelta(lock, [50, 6], true);
ok(d[0] === 20 && d[1] === 0 && lock.axis === 'h', 'jitter resets turn accumulation');
d = M.dragLockDelta(lock, [50, 12], true);
ok(lock.axis === 'h', 'perpendicular below threshold after reset stays h');
/* 一步大幅改方向（事件合併）也切換，切換當步不跳位、之後跟著走 */
lock = M.createDragLock([0, 0]);
M.dragLockDelta(lock, [-60, 0], true);
d = M.dragLockDelta(lock, [-60, 50], true);
ok(d[0] === 0 && d[1] === 0 && lock.axis === 'v', 'big direction change switches axis');
d = M.dragLockDelta(lock, [-55, 80], true);
ok(d[0] === 0 && d[1] === 30, 'vertical follow after big switch');
/* 切換後放開 Shift 回自由且不跳位（接續下方舊序列的 lock 狀態另建） */
lock = M.createDragLock([0, 0]);
M.dragLockDelta(lock, [30, 10], true);
d = M.dragLockDelta(lock, [40, 50], true);
ok(d[0] === 0 && d[1] === 0 && lock.axis === 'v', 'lock h then vertical dominant switches');
/* 放開 Shift 回自由且不跳位 */
d = M.dragLockDelta(lock, [45, 60], false);
ok(d[0] === 5 && d[1] === 10, 'release shift free no jump');
d = M.dragLockDelta(lock, [50, 70], false);
ok(d[0] === 5 && d[1] === 10, 'free drag continues');
/* 再按 Shift 以新錨點判定：垂直拖得多→鎖垂直 */
d = M.dragLockDelta(lock, [55, 110], true);
ok(d[0] === 0 && d[1] === 40, 're-lock vertical');
/* 不按 Shift 完全等同舊行為（增量原樣） */
lock = M.createDragLock([100, 100]);
d = M.dragLockDelta(lock, [130, 80], false);
ok(d[0] === 30 && d[1] === -20, 'no shift plain delta');
/* 中途才按 Shift：以按下當下為錨點判定主方向，不跳回起點軸線 */
lock = M.createDragLock([0, 0]);
M.dragLockDelta(lock, [30, 10], false);
d = M.dragLockDelta(lock, [40, 20], true);
ok(d[0] === 10 && d[1] === 0, 'mid-drag shift locks from press point');

console.log('measure-476-test: ' + n + ' passed, 0 failed');
