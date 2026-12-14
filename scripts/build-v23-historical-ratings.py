#!/usr/bin/env python3
"""Migrate historical eras (2024/2025/2026) to the V2.3 rating system.

Inputs are the committed season-*.json files only (annual-proxy-v1 dims derived
from each player's evidence.inputMetrics; HS% is not an input there) plus the
frozen classic V2.3 snapshot (src/data/ratings2026.v23.json) and teams2026.ts
seeds. No network, no fabricated stats:

- 2026 players present in the snapshot copy its fused dims + overall verbatim
  (identity matched by handle, unique on both sides), and the 4 classic
  fallback players copy their seed dims + legacy rating, exactly as the
  classic runtime (teams2026.makePlayer) shows them.
- Every other player keeps the *ranking* of their annual-proxy dims inside
  the single league-wide pool of their year, remapped onto the snapshot's
  per-dimension distribution (V2.3 anchor scale). The source model declares
  clutch a neutral dimension (all tied), so it anchors at the snapshot median.
- Overall uses Scheme B weights (Duelist aim 50%, other roles 38%, IGL 38%)
  and the 72-96 four-band pyramid of playerRatingsV23.projectV23Edit,
  replicated exactly. Historical intl-round splits do not exist in the repo,
  so evidence.rounds is the sample-size gate (>=100 uncapped, else 92/90),
  disclosed here rather than hidden.

Generation runs once from the legacy files (guarded by the legacy
ratingModel marker; restore the file from git to regenerate). --check only
recomputes overalls/alignment from the migrated dims and compares.
"""
import json
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DIMS = ('aim', 'gameSense', 'clutch', 'utility', 'composure')
WEIGHTS = {
    'Duelist': [50, 17, 11, 12, 10],
    'Initiator': [38, 23, 11, 18, 10],
    'Controller': [38, 20, 11, 19, 12],
    'Sentinel': [38, 22, 15, 15, 10],
    'Flex': [38, 21, 13, 16, 12],
}
LEGACY_WEIGHTS = [0.28, 0.24, 0.16, 0.18, 0.14]
BANDS = [(93, 96, 0.04), (88, 92, 0.176), (81, 87, 0.477), (72, 80, 0.307)]
NEW_MODEL = (
    'v23-historical: annual-proxy 输入（evidence.inputMetrics，HS% 不入模）按全联盟统一大池'
    '分位重映射至 V2.3 参照分布；总评走方案 B（决斗枪法 50%，其余功能/指挥 38%）与 72–96 四档金字塔；'
    '2026 已上榜选手与经典 V2.3 快照逐字对齐；clutch 为源模型中性维，按参照中位数锚定。'
)
NEW_VERSION = 'v1.1.0-annual-stage-v23'


def nearest_even(x: float) -> int:
    fl = math.floor(x)
    if x - fl == 0.5 and fl % 2 == 0:
        return fl
    return math.floor(x + 0.5) if x >= 0 else -math.floor(-x + 0.5)


def js_round(x: float) -> int:
    return math.floor(x + 0.5)


def percentile_values(values):
    """Average-rank percentile (0..1) per element, league-wide pool."""
    order = sorted(range(len(values)), key=lambda i: values[i])
    out = [0.0] * len(values)
    i = 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and values[order[j + 1]] == values[order[i]]:
            j += 1
        pct = ((i + j) / 2) / max(1, len(order) - 1)
        for k in range(i, j + 1):
            out[order[k]] = pct
        i = j + 1
    return out


def quantile_map(pct, sorted_ref):
    pos = pct * (len(sorted_ref) - 1)
    lo = math.floor(pos)
    hi = math.ceil(pos)
    val = sorted_ref[lo] + (sorted_ref[hi] - sorted_ref[lo]) * (pos - lo)
    return nearest_even(val)


def scheme_b_raw(dims, role):
    w = WEIGHTS[role]
    return sum(dims[d] * w[i] for i, d in enumerate(DIMS))


def band_overalls(rows):
    """rows: dicts with key/handle/raw/sample. Returns {key: overall}.

    Replicates projectV23Edit quota logic exactly.
    """
    order = sorted(rows, key=lambda r: (-r['raw'], r['handle']))
    counts = [nearest_even(len(order) * frac) for _, _, frac in BANDS]
    counts[2] += len(order) - sum(counts)
    top = [r for r in order if r['sample'] >= 100][:counts[0]]
    top_keys = {id(r) for r in top}
    rest = [r for r in order if id(r) not in top_keys]
    quotas = [top, rest[:counts[1]], rest[counts[1]:counts[1] + counts[2]], rest[counts[1] + counts[2]:]]
    result = {}
    for band_idx, group in enumerate(quotas):
        lo, hi, _ = BANDS[band_idx]
        for r in group:
            first = next(i for i, g in enumerate(group) if g['raw'] == r['raw'])
            tied = sum(1 for g in group if g['raw'] == r['raw'])
            mean_pos = first + (tied - 1) / 2
            uncapped = nearest_even(hi - (mean_pos / max(1, len(group) - 1)) * (hi - lo))
            cap = 96 if r['sample'] >= 100 else 92 if r['sample'] > 0 else 90
            result[r['key']] = min(uncapped, cap)
    return result


def load_snapshot():
    snap = json.loads((ROOT / 'src/data/ratings2026.v23.json').read_text(encoding='utf-8'))
    ref = {d: sorted(row['stats'][d] for row in snap.values()) for d in DIMS}
    return snap, ref


PLAYER_RE = re.compile(
    r"^\s*p\('([^']+)', '([^']+)', '([^']+)', '[^']+', '([^']+)', "
    r"\[(\d+), (\d+), (\d+), (\d+), (\d+)\]", re.M)
TEAM_RE = re.compile(r"\n    shortName: '([^']+)',")


def load_classic_seeds():
    txt = (ROOT / 'src/data/teams2026.ts').read_text(encoding='utf-8')
    active = txt.split('const TEAM_SEEDS:', 1)[1].split('export const TEAMS_2026:', 1)[0]
    seeds = {}
    for block in re.split(r'\n  \{\n', active):
        team = TEAM_RE.search(block)
        if not team:
            continue
        for m in PLAYER_RE.finditer(block):
            pid, handle, role = m.group(1), m.group(2), m.group(4)
            dims = [int(x) for x in m.groups()[4:9]]
            assert handle.lower() not in seeds, f'duplicate classic handle {handle}'
            seeds[handle.lower()] = {'id': pid, 'team': team.group(1), 'role': role, 'dims': dims}
    return seeds


def legacy_rating(dims_list):
    return js_round(sum(a * b for a, b in zip(dims_list, LEGACY_WEIGHTS)))


def season_players(data):
    return [p for r in data['regions'] for t in r['teams'] for p in t['roster']]


def remapped_dims(players, ref):
    """Percentile-remap each dim league-wide onto the snapshot distribution."""
    pcts = {d: percentile_values([p[d] for p in players]) for d in DIMS}
    return [
        {d: quantile_map(pcts[d][i], ref[d]) for d in DIMS}
        for i in range(len(players))
    ]


def migrate_year(year, snap, ref, seeds):
    path = ROOT / f'src/data/eras/season-{year}.json'
    data = json.loads(path.read_text(encoding='utf-8'))
    players = season_players(data)
    handles = [p['handle'].lower() for p in players]
    assert len(set(handles)) == len(players), f'{year}: duplicate handles'
    new_dims = remapped_dims(players, ref)
    report = {'year': year, 'snapshot': 0, 'legacy': 0, 'remapped': 0}

    if year == 2026:
        for i, p in enumerate(players):
            seed = seeds.get(p['handle'].lower())
            if seed and seed['id'] in snap:
                row = snap[seed['id']]
                for d in DIMS:
                    p[d] = row['stats'][d]
                p['rating'] = row['overall']
                report['snapshot'] += 1
            elif seed:
                for d, v in zip(DIMS, seed['dims']):
                    p[d] = v
                p['rating'] = legacy_rating(seed['dims'])
                report['legacy'] += 1
            else:
                for d in DIMS:
                    p[d] = new_dims[i][d]
                report['remapped'] += 1
        # Candidates join the frozen 199-row reference cohort (batch form of
        # projectV23Edit insertion); snapshot overalls stay frozen.
        cohort = [
            {'key': f'snap:{pid}', 'handle': row['handle'], 'raw': row['raw'],
             'sample': row['intlRounds']}
            for pid, row in snap.items()
        ]
        cand_keys = []
        for p in players:
            seed = seeds.get(p['handle'].lower())
            if seed and (seed['id'] in snap or True):
                continue  # snapshot + legacy matched players are frozen above
            cohort.append({
                'key': f"hist:{p['id']}", 'handle': p['handle'],
                'raw': scheme_b_raw(p, p['role']),
                'sample': p['evidence']['rounds'],
            })
            cand_keys.append(p['id'])
        overalls = band_overalls(cohort)
        for p in players:
            if p['id'] in cand_keys:
                p['rating'] = overalls[f"hist:{p['id']}"]
    else:
        for i, p in enumerate(players):
            for d in DIMS:
                p[d] = new_dims[i][d]
        report['remapped'] = len(players)
        rows = [
            {'key': p['id'], 'handle': p['handle'], 'raw': scheme_b_raw(p, p['role']),
             'sample': p['evidence']['rounds']}
            for p in players
        ]
        overalls = band_overalls(rows)
        for p in players:
            p['rating'] = overalls[p['id']]

    for p in players:
        p['marketValue'] = p['rating'] * 1800
    return data, report


def check_year(year, snap, seeds):
    path = ROOT / f'src/data/eras/season-{year}.json'
    data = json.loads(path.read_text(encoding='utf-8'))
    players = season_players(data)
    errors = []
    for p in players:
        if p['marketValue'] != p['rating'] * 1800:
            errors.append(f"{p['handle']}: marketValue {p['marketValue']} != rating*1800")
        if not (72 <= p['rating'] <= 96):
            errors.append(f"{p['handle']}: rating {p['rating']} outside 72-96 (legacy fallback excepted)")
    if year == 2026:
        cohort = [
            {'key': f'snap:{pid}', 'handle': row['handle'], 'raw': row['raw'],
             'sample': row['intlRounds']}
            for pid, row in snap.items()
        ]
        cand_ids = set()
        for p in players:
            seed = seeds.get(p['handle'].lower())
            if seed and seed['id'] in snap:
                row = snap[seed['id']]
                if [p[d] for d in DIMS] != [row['stats'][d] for d in DIMS] or p['rating'] != row['overall']:
                    errors.append(f"{p['handle']}: not aligned with snapshot {seed['id']}")
            elif seed:
                if [p[d] for d in DIMS] != seed['dims'] or p['rating'] != legacy_rating(seed['dims']):
                    errors.append(f"{p['handle']}: not aligned with classic fallback")
            else:
                cand_ids.add(p['id'])
                cohort.append({
                    'key': f"hist:{p['id']}", 'handle': p['handle'],
                    'raw': scheme_b_raw(p, p['role']),
                    'sample': p['evidence']['rounds'],
                })
        overalls = band_overalls(cohort)
        # The 4 legacy-fallback players keep their classic rating by design;
        # their values may sit outside the band pyramid.
        for p in players:
            seed = seeds.get(p['handle'].lower())
            if p['id'] in cand_ids and overalls[f"hist:{p['id']}"] != p['rating']:
                errors.append(f"{p['handle']}: overall {p['rating']} != recomputed {overalls[f'hist:{p['id']}']}")
            if seed and seed['id'] not in snap and not (72 <= p['rating'] <= 96):
                errors.append(f"{p['handle']}: legacy fallback rating {p['rating']} outside bands")
    else:
        rows = [
            {'key': p['id'], 'handle': p['handle'], 'raw': scheme_b_raw(p, p['role']),
             'sample': p['evidence']['rounds']}
            for p in players
        ]
        overalls = band_overalls(rows)
        for p in players:
            if overalls[p['id']] != p['rating']:
                errors.append(f"{p['handle']}: overall {p['rating']} != recomputed {overalls[p['id']]}")
    return errors


def summarize(year, data):
    players = season_players(data)
    bands = [sum(1 for p in players if lo <= p['rating'] < hi + 1) for lo, hi, _ in BANDS]
    top5 = sorted(players, key=lambda p: (-p['rating'], p['handle']))[:5]
    edg = next(t for r in data['regions'] for t in r['teams'] if t['id'] == 'edg')
    edg_avg = round(sum(p['rating'] for p in edg['roster']) / 5, 1)
    print(f"{year}: n={len(players)} bands93-96/88-92/81-87/72-80={bands} "
          f"rating {min(p['rating'] for p in players)}-{max(p['rating'] for p in players)} EDGavg={edg_avg}")
    print('  top5: ' + ', '.join(f"{p['handle']} {p['rating']}" for p in top5))
    cn = [p for p in players if p['nationality'] == 'CN']
    cn_top = sorted(cn, key=lambda p: (-p['rating'], p['handle']))[:5]
    print('  CN top5: ' + ', '.join(f"{p['handle']} {p['rating']}" for p in cn_top))
    return players


def main():
    snap, ref = load_snapshot()
    seeds = load_classic_seeds()
    check_only = '--check' in sys.argv
    if check_only:
        all_errors = []
        for year in (2024, 2025, 2026):
            all_errors += [f'{year}: {e}' for e in check_year(year, snap, seeds)]
        if all_errors:
            print('CHECK FAILED:')
            for e in all_errors[:40]:
                print(' -', e)
            raise SystemExit(1)
        print('CHECK OK: overalls, 2026 alignment and market values reproduce from committed dims')
        return
    for year in (2024, 2025, 2026):
        path = ROOT / f'src/data/eras/season-{year}.json'
        data = json.loads(path.read_text(encoding='utf-8'))
        if 'v23-historical' in data.get('ratingModel', ''):
            raise ValueError(f'{year}: already migrated; restore the legacy file from git to regenerate')
        migrated, report = migrate_year(year, snap, ref, seeds)
        migrated['version'] = NEW_VERSION
        migrated['ratingModel'] = NEW_MODEL
        path.write_text(
            json.dumps(migrated, ensure_ascii=False, separators=(',', ':')) + '\n',
            encoding='utf-8')
        print(f"{year} migrated: snapshot={report['snapshot']} legacy={report['legacy']} "
              f"remapped={report['remapped']}")
        summarize(year, migrated)
    errors = []
    for year in (2024, 2025, 2026):
        errors += [f'{year}: {e}' for e in check_year(year, snap, seeds)]
    if errors:
        print('POST-GENERATION CHECK FAILED:')
        for e in errors[:40]:
            print(' -', e)
        raise SystemExit(1)
    print('generated + self-check OK')


if __name__ == '__main__':
    main()
