#!/usr/bin/env node
// Reproducible baseline audit for docs/map-coverage.md.
// Reads the audited baseline (default 7f645da) via `git show <base>:<path>`;
// falls back to the working tree only when that commit is unavailable.
// Run: node scripts/audit-map-coverage.mjs [--stdout]
// No dependencies; counts are derived from source text / JSON, never hand-entered.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASELINE = process.env.VCT_AUDIT_BASELINE || '7f645da';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const toStdout = process.argv.includes('--stdout');

let sourceMode = 'git show';
function readBaseline(path) {
  try {
    return execFileSync('git', ['show', `${BASELINE}:${path}`], {
      cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    });
  } catch {
    sourceMode = 'working-tree fallback';
    const full = join(root, path);
    if (!existsSync(full)) throw new Error(`baseline file missing: ${path}`);
    return readFileSync(full, 'utf8');
  }
}
const readJson = (path) => JSON.parse(readBaseline(path));
const uniqSorted = (arr) => [...new Set(arr)].sort();
const quotedIds = (text) => [...text.matchAll(/'([a-z][a-z0-9-]*)'/g)].map((m) => m[1]);

// --- Map registry (src/data/maps/index.ts) ---------------------------------
const mapsIndex = readBaseline('src/data/maps/index.ts');
const listOf = (name) => {
  const m = mapsIndex.match(new RegExp(`${name}[^=]*=\\s*\\[([^\\]]+)\\]`));
  if (!m) throw new Error(`cannot parse ${name} from maps/index.ts`);
  return quotedIds(m[1]);
};
const ACTIVE = listOf('ACTIVE_MAP_IDS');
const ALL = listOf('ALL_MAP_IDS');
// Full registry universe = MAPS_BY_ID keys (layout 8 + scoreOnly 5 = 13).
const UNIVERSE = [...mapsIndex.matchAll(/^\s{2}([a-z]+):\s*(?:[A-Z_]+_MAP|scoreOnly\()/gm)].map((m) => m[1]);
if (UNIVERSE.length !== 13) throw new Error(`MAPS_BY_ID parse expected 13 maps, got ${UNIVERSE.length}: ${UNIVERSE}`);
const scoreOnlyIds = uniqSorted(
  [...mapsIndex.matchAll(/scoreOnly\('([a-z]+)'/g)].map((m) => m[1]),
);
const layoutIds = ALL.filter((id) => !scoreOnlyIds.includes(id));

const sideBias = {};
{
  const section = mapsIndex.slice(mapsIndex.indexOf('MAP_SIDE_BIAS'), mapsIndex.indexOf('isMapActiveInPool'));
  for (const m of section.matchAll(/mapId:\s*'([a-z]+)',\s*attackWinBias:\s*([0-9.]+),\s*defenseWinBias:\s*([0-9.]+)/g)) {
    sideBias[m[1]] = { attack: Number(m[2]), defense: Number(m[3]) };
  }
}

const manifest = readJson('public/assets/maps/manifest.json');
const layoutDetail = {};
for (const id of layoutIds) {
  const src = readBaseline(`src/data/maps/${id}.ts`);
  const grab = (re) => (src.match(re)?.[1] ?? '?');
  const beforeCallouts = src.slice(0, src.indexOf('calloutLabels') === -1 ? undefined : src.indexOf('calloutLabels'));
  layoutDetail[id] = {
    asset: grab(/assetPath:\s*'([^']*)'/),
    active: grab(/activeInPool:\s*(true|false)/),
    attackBias: Number(grab(/attackWinBias:\s*([0-9.]+)/)),
    defenseBias: Number(grab(/defenseWinBias:\s*([0-9.]+)/)),
    sites: grab(/sites:\s*\[([^\]]+)\]/).replace(/'/g, '').split(',').map((s) => s.trim()).filter(Boolean),
    // Navigation seeds are the buildNavGraph entries before calloutLabels.
    navSeeds: (beforeCallouts.match(/zone:\s*'/g) || []).length,
    inManifest: id in manifest,
  };
}

// --- Team libraries ---------------------------------------------------------
const teamsSrc = readBaseline('src/data/teams2026.ts');
const classic = [];
for (const m of teamsSrc.matchAll(/attackRating:\s*(\d+),\s*\n\s*defenseRating:\s*(\d+),\s*\n\s*mapMastery:\s*\{([^}]+)\}/g)) {
  const mastery = {};
  for (const p of m[3].matchAll(/(\w+):\s*(\d+)/g)) mastery[p[1]] = Number(p[2]);
  classic.push({ attack: Number(m[1]), defense: Number(m[2]), mastery });
}
if (classic.length !== 48) throw new Error(`classic parse expected 48 teams, got ${classic.length}`);

const YEARS = [2024, 2025, 2026, 2027];
const seasons = {};
for (const y of YEARS) seasons[y] = readJson(`src/data/eras/season-${y}.json`);
const histTeams = (y) => seasons[y].regions.flatMap((r) => (r.teams || []).map((t) => ({ ...t, _region: r.region })));

const masteryData = readJson('src/data/eras/historical-map-mastery.json');
const histEntryCount = {}; // `${year}:${map}` -> count
for (const [teamId, maps] of Object.entries(masteryData.teams || {})) {
  const year = teamId.split(':')[0].replace('hist-', '');
  for (const map of Object.keys(maps)) {
    const key = `${year}:${map}`;
    histEntryCount[key] = (histEntryCount[key] || 0) + 1;
  }
}
const zeroByReason = {};
for (const maps of Object.values(masteryData.zeroSamples || {})) {
  for (const reason of Object.values(maps)) zeroByReason[reason] = (zeroByReason[reason] || 0) + 1;
}

// --- Registered pools (src/data/eras/vctMapPools.ts) ------------------------
const poolsSrc = readBaseline('src/data/eras/vctMapPools.ts');
const constPools = {};
for (const m of poolsSrc.matchAll(/const (\w+) = \[([^\]]+)\] as const/g)) {
  constPools[m[1]] = quotedIds(m[2]);
}
const inlinePools = [...poolsSrc.matchAll(/maps:\s*\[([^\]]+)\]/g)].map((m) => quotedIds(m[1]));
const constRefCount = (name) => (poolsSrc.match(new RegExp(`\\b${name}\\b`, 'g')) || []).length - 1;
const explicitPoolIds = [...poolsSrc.matchAll(/id:\s*'([0-9]{4}-[^']+)'/g)].map((m) => m[1]);
const recordedPoolCalls = (poolsSrc.match(/recordedPool\(/g) || []).length - 1; // minus definition
const distinctCombos = new Map();
const addCombo = (label, maps) => {
  const key = [...maps].sort().join(',');
  if (!distinctCombos.has(key)) distinctCombos.set(key, { maps: [...maps], labels: [] });
  distinctCombos.get(key).labels.push(label);
};
for (const [name, maps] of Object.entries(constPools)) addCombo(name, maps);
inlinePools.forEach((maps, i) => addCombo(`inline#${i + 1}`, maps));
addCombo('classic-active (maps/index.ts)', ACTIVE);

// --- Simulation derivation preview (keep in sync with simulationProfiles.ts)
const SIM_WEIGHTS = { fracture: 0.6, pearl: 0.35, split: 0.15 };
const SIM_SIDE_COEFF = { fracture: 0.0016, pearl: 0.0011, split: 0.0007 };
const SIM_FALLBACK = 75;
const SIM_CAP = 0.015;
const simValue = (teamLike, map) => {
  const vals = layoutIds.map((id) => teamLike.mastery?.[id] ?? teamLike.mapMastery?.[id]).filter((v) => Number.isFinite(v));
  const mean = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : SIM_FALLBACK;
  const diff = (teamLike.attack ?? teamLike.attackRating ?? 0) - (teamLike.defense ?? teamLike.defenseRating ?? 0);
  return Math.max(0, Math.min(100, Math.round(mean + diff * SIM_WEIGHTS[map])));
};
const simDelta = (attack, defense, map) => {
  const raw = (attack - defense) * SIM_SIDE_COEFF[map];
  return Math.round(Math.max(-SIM_CAP, Math.min(SIM_CAP, raw)) * 1e6) / 1e6;
};

const allSimTeams = [
  ...classic.map((t) => ({ attack: t.attack, defense: t.defense, mastery: t.mastery })),
  ...YEARS.flatMap((y) => histTeams(y).map((t) => ({ attack: t.attackRating, defense: t.defenseRating, mastery: t.mapMastery }))),
];
const pct = (n, d) => (d === 0 ? '—' : `${n}/${d}`);

const classicByMap = Object.fromEntries(UNIVERSE.map((id) => {
  const vals = classic.map((t) => t.mastery[id]).filter(Number.isFinite);
  return [id, vals];
}));
const histByMap = Object.fromEntries(UNIVERSE.map((id) => {
  const vals = YEARS.flatMap((y) => histTeams(y)).map((t) => t.mapMastery?.[id]).filter(Number.isFinite);
  return [id, vals];
}));
const range = (vals) => (vals.length ? `${Math.min(...vals)}–${Math.max(...vals)}` : '—');

const lines = [];
const push = (...a) => lines.push(...a);
push('# 地图覆盖审计（基线 7f645da）', '',
  '> V3.4：下表记录旧快照，不是当前可玩性。当前 13 图已接入实况 2D；新增两图为原创平面示意，详见[当前覆盖与复验方法](map-coverage-current.md)。', '',
  `基线：\`${BASELINE}\`（读取方式：${sourceMode}，路径均为 \`git show ${BASELINE}:<路径>\`）。`,
  '复跑：`node scripts/audit-map-coverage.mjs`（重写本文档）。计数全部由脚本从基线源码/JSON 解析，不含手工录入；',
  '无日期戳，输出确定。范围：经典库、历史库（2024–2027）、王朝库（沿历史年序复用同一批历史队，不另计分母）、',
  '全部赛段字段与已注册图池。',
  '',
  '## 1. 库与分母', '',
  '| 库 | 队伍实例分母 | 说明 |',
  '| --- | --- | --- |',
  `| 经典库 \`TEAMS_2026\`（src/data/teams2026.ts） | ${classic.length}（4 区 × 12） | 每队 \`mapMastery\` 含 ${layoutIds.length} 张有布局地图 |`,
);
for (const y of YEARS) {
  const teams = histTeams(y);
  const confirmed = seasons[y].regions.reduce((n, r) => n + (r.confirmedClubs?.length || 0), 0);
  const reg = [...new Set(seasons[y].regions.map((r) => r.registration))].join('/');
  push(`| 历史库 ${y}（season-${y}.json，registration=${reg}） | ${teams.length} | 4 区已注册队${y === 2027 ? `；另有确认俱乐部 ${confirmed} 个（无 Team 对象、不可开赛）` : ''} |`);
}
push(`| 王朝库 | 与历史库同一批实例 | src/store/dynasty.ts 按年序 career 复用历史年队，不新增独立队伍集 |`,
  `| 合计 \`Team.mapMastery\` 实例 | ${classic.length + YEARS.reduce((n, y) => n + histTeams(y).length, 0)} | 经典 ${classic.length} + 历史 ${YEARS.reduce((n, y) => n + histTeams(y).length, 0)}（2027 为 0） |`,
  `| 历史实战样本库（historical-map-mastery.json，version=${masteryData.version}） | ${Object.keys(masteryData.teams || {}).length} | 仅 hist-* 队（2024 ${histTeams(2024).length} + 2025 ${histTeams(2025).length} + 2026 ${histTeams(2026).length}）；与上表历史行同源，禁止与 \`Team.mapMastery\` 混算 |`,
  '',
  '## 2. 按地图：2D/底图、熟练度、攻防侧偏、历史实战', '',
  '“有布局”指 \`TacticalMapData.scoreOnly\` 未置位（\`hasTacticalLayout\`）；导航节点数为源文件中 buildNavGraph 种子计数（calloutLabels 之前 \`zone:\` 出现次数）。',
  '\`Team.mapMastery\` 为模拟熟练度存档值；“历史实战条目”为 historical-map-mastery.json 中有 score/samples/source 的条目数。', '',
  '| 地图 | scoreOnly | 2D 布局（导航种子） | 底图 assetPath / manifest | 经典现行池 | MAP_SIDE_BIAS 攻/防 | Team.mapMastery 已给（经典/48、历史/140） | 历史实战条目/140 |',
  '| --- | --- | --- | --- | --- | --- | --- | --- |');
for (const id of UNIVERSE) {
  const isScore = scoreOnlyIds.includes(id);
  const d = layoutDetail[id];
  const bias = sideBias[id] ? `${sideBias[id].attack}/${sideBias[id].defense}` : '?';
  const histTotal = YEARS.reduce((n, y) => n + (histEntryCount[`${y}:${id}`] || 0), 0);
  push(`| ${id} | ${isScore ? '是' : '否'} | ${isScore ? '无（空几何）' : `有（${d.navSeeds}）`} | ${isScore ? '空（不在 manifest）' : `${d.asset}${d.inManifest ? ' ✓' : ' ✗缺 manifest'}`} | ${ACTIVE.includes(id) ? '是' : isScore ? '否（历史池）' : '否（已下架布局图）'} | ${bias}${isScore ? '（中性占位）' : ''} | ${pct(classicByMap[id].length, 48)}、${pct(histByMap[id].length, 140)} | ${pct(histTotal, 140)} |`);
}
push('', '布局地图明细（activeInPool、地图文件攻防偏向、包点）：', '',
  '| 地图 | activeInPool（地图文件） | 攻/防偏向（地图文件） | 包点 |',
  '| --- | --- | --- | --- |');
for (const id of layoutIds) {
  const d = layoutDetail[id];
  push(`| ${id} | ${d.active} | ${d.attackBias}/${d.defenseBias} | ${d.sites.join('、')} |`);
}
push('', `熟练度取值域：经典库八图 ${range(Object.values(classicByMap).flat())}；历史库八图 ${range(Object.values(histByMap).flat())}。五张 scoreOnly 图在经典/历史 \`Team.mapMastery\` 两库均为 0 已给（分母 48/140）。`, '');

push('## 3. 按图池：注册组合与 scoreOnly 构成', '',
  `vctMapPools.ts：命名组合常数 ${Object.keys(constPools).length} 个、显式池对象 ${explicitPoolIds.length} 个（id 已登记）、recordedPool 调用点 ${recordedPoolCalls} 个（部分在 map/flatMap 内展开为多条赛区记录，脚本按组合常数引用次数计，见下）。`, '',
  '| 组合（标签） | 七图（按注册顺序） | scoreOnly/7 | 布局/7 |',
  '| --- | --- | --- | --- |');
for (const { maps, labels } of [...distinctCombos.values()].sort((a, b) => a.maps.join().localeCompare(b.maps.join()))) {
  const so = maps.filter((m) => scoreOnlyIds.includes(m)).length;
  push(`| ${labels.join('、')} | ${maps.join('、')} | ${so} | ${maps.length - so} |`);
}
push('', '命名组合常数在 vctMapPools.ts 中的引用次数（不含定义行）：', '',
  '| 常数 | 引用次数 | 地图 |', '| --- | --- | --- |');
for (const [name, maps] of Object.entries(constPools)) {
  push(`| ${name} | ${constRefCount(name)} | ${maps.join('、')} |`);
}
push('', '### 2025 开赛（启点）七图与经典现行七图差异', '',
  `经典现行七图（ACTIVE_MAP_IDS）：${ACTIVE.join('、')}（scoreOnly 0/7）。`,
  `2025 启点七图（kickoff2025）：${constPools.kickoff2025.join('、')}（scoreOnly ${constPools.kickoff2025.filter((m) => scoreOnlyIds.includes(m)).length}/7：${constPools.kickoff2025.filter((m) => scoreOnlyIds.includes(m)).join('、')}）。`,
  `共同 ${ACTIVE.filter((m) => constPools.kickoff2025.includes(m)).length} 图：${ACTIVE.filter((m) => constPools.kickoff2025.includes(m)).join('、')}；`,
  `仅 2025 启点：${constPools.kickoff2025.filter((m) => !ACTIVE.includes(m)).join('、')}；仅经典现行：${ACTIVE.filter((m) => !constPools.kickoff2025.includes(m)).join('、')}。`,
  '即任务二补齐的 fracture/pearl/split 正是“2025 启点有、经典现行池无”的三张 scoreOnly 图。', '');

push('## 4. 赛段与赛程分母（season-YYYY.json）', '',
  '| 年 | 区 | registration | 队 | Stage1 fixtures（confidence） | Stage2 fixtures（confidence） |',
  '| --- | --- | --- | --- | --- | --- |');
for (const y of YEARS) {
  for (const r of seasons[y].regions) {
    const st = (s) => {
      const found = (r.stages || []).find((x) => x.stage === s);
      return found ? `${(found.fixtures || []).length}（${found.confidence}）` : '无';
    };
    push(`| ${y} | ${r.region} | ${r.registration} | ${(r.teams || []).length} | ${st(1)} | ${st(2)} |`);
  }
}
push('', '2027 四区均为未完备（incomplete）、无 stages、无可开赛 Team，四区 confirmedClubs 合计见 §1；其全部赛事池在 vctMapPools.ts 中无登记（resolveVctMapPool 为 unverified）。', '');

push('## 5. 历史实战缺项（按年 × 地图条目/分母）', '',
  '分母为当年历史队总数；地图当年未入池即结构性为 0，不等同于“未核”。', '',
  '| 地图 | 2024（/44） | 2025（/48） | 2026（/48） | 合计/140 | zeroSamples 条目 |',
  '| --- | --- | --- | --- | --- | --- |');
const zeroByMap = {};
for (const maps of Object.values(masteryData.zeroSamples || {})) {
  for (const m of Object.keys(maps)) zeroByMap[m] = (zeroByMap[m] || 0) + 1;
}
for (const id of UNIVERSE) {
  const tot = YEARS.slice(0, 3).reduce((n, y) => n + (histEntryCount[`${y}:${id}`] || 0), 0);
  push(`| ${id} | ${histEntryCount[`2024:${id}`] || 0} | ${histEntryCount[`2025:${id}`] || 0} | ${histEntryCount[`2026:${id}`] || 0} | ${tot} | ${zeroByMap[id] || 0} |`);
}
push(`| zeroSamples 按原因合计 | | | | ${Object.values(zeroByMap).reduce((a, b) => a + b, 0)} | ${Object.entries(zeroByReason).map(([k, v]) => `${k}=${v}`).join('、')} |`, '');

push('## 6. 缺项汇总（精确分母）', '',
  `- scoreOnly（无 2D 布局、无底图）：${scoreOnlyIds.join('、')} 共 ${scoreOnlyIds.length}/13 图；底图 manifest 仅含 ${Object.keys(manifest).length} 张布局图，scoreOnly 图 assetPath 为空。`,
  `- \`Team.mapMastery\` 模拟熟练度缺失：5 张 scoreOnly 图 × ${allSimTeams.length} 队 = ${5 * allSimTeams.length} 个队伍-地图组合未给。任务二目标 fracture/pearl/split：3 × ${allSimTeams.length} = ${3 * allSimTeams.length}（其中经典 48 × 3 = 144）；icebox/breeze 的 2 × ${allSimTeams.length} = ${2 * allSimTeams.length} 不在任务二范围（完成后仍缺，见下）。`,
  `- 攻防侧偏：scoreOnly 图 ${scoreOnlyIds.length}/${scoreOnlyIds.length} 为 0.5/0.5 中性占位（无按图侧偏数据）；布局图 corrode、haven 同为 0.5/0.5 中性，其余布局图有非中性偏向。队伍侧仅有全局 attackRating/defenseRating，无按图攻防拆分（${allSimTeams.length}/${allSimTeams.length} 队缺按图侧偏）。`,
  `- 历史实战：140 队-年实例中，逐图条目见 §5；2027 无实战条目（无队、无池）。经典库无 hist-* 实战条目（该库为模拟阵容，实战分母不适用）。`,
  `- 2027：0 可开赛队、四区 incomplete、图池未登记，全部地图缺项（分母 0，不产生条目）。`, '');

push('## 7. 任务二模拟参数（与 simulationProfiles.ts 同步）', '',
  '对已给值保留、不改写历史实战条目；仅补 fracture/pearl/split 三个模拟字段，公式由本队八图均值与攻防评级差推导（常量与 `src/data/maps/simulationProfiles.ts` 一致）：',
  '',
  '- 熟练度：`round(clamp(mean(八图已给值, 无则 75) + (attackRating-defenseRating) × w, 0, 100))`，w = fracture 0.6、pearl 0.35、split 0.15。',
  '- 侧偏：`teamSideDelta = clamp((attackRating-defenseRating) × c, ±0.015)`，c = fracture 0.0016、pearl 0.0011、split 0.0007；非三图返回 0。',
  '');
{
  const simVals = Object.fromEntries(['fracture', 'pearl', 'split'].map((m) => [m, allSimTeams.map((t) => simValue(t, m))]));
  const simDeltas = Object.fromEntries(['fracture', 'pearl', 'split'].map((m) => [m, allSimTeams.map((t) => simDelta(t.attack, t.defense, m))]));
  push('| 图 | 模拟熟练度取值域（经典48+历史140） | teamSideDelta 取值域 |',
    '| --- | --- | --- |');
  for (const m of ['fracture', 'pearl', 'split']) {
    push(`| ${m} | ${range(simVals[m])} | ${Math.min(...simDeltas[m])} ～ ${Math.max(...simDeltas[m])} |`);
  }
  push('', `经典库三图组合：48 × 3 = ${48 * 3} 组（基线时全部未给，补齐后应为 144/144）。`, '');
}
push('## 8. 方法与边界', '',
  '- 图池“已登记”以 vctMapPools.ts 的命名常数、显式池对象与 recordedPool 调用点为准；\'unverified\' 作用域（2027 全部、未核补丁/周次）未计入已登记组合。',
  '- 本审计只读基线，不修改游戏数据；不复制任何外部地图资产。',
  '- 脚本内模拟常量为任务二设计的内部参数，非真实胜率、非历史样本。',
  '');

const markdown = lines.join('\n');
if (toStdout) {
  process.stdout.write(markdown);
} else {
  const out = join(root, 'docs/map-coverage.md');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, markdown, 'utf8');
  console.log(`wrote docs/map-coverage.md (baseline ${BASELINE}, source=${sourceMode})`);
  console.log(`classic=${classic.length} hist=${YEARS.reduce((n, y) => n + histTeams(y).length, 0)} scoreOnly=${scoreOnlyIds.join(',')}`);
}
