#!/usr/bin/env python3
"""Project the verified offline V2.3 preview into the runtime roster; no fetch."""
import hashlib
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
INPUT = ROOT / 'ratings-research/v2_aim_core/v23_ratings_preview.json'
SOURCE_SHA256 = 'cf76edce2e6ad6f56baf0470fd1d17366a947438a7ef2607d8e3275c23454b2f'
OUTPUT = ROOT / 'src/data/ratings2026.v23.json'
DIMS = ('aim', 'gameSense', 'clutch', 'utility', 'composure')
PLAYER = re.compile(
    r"^\s*p\('([^']+)', '([^']+)', '([^']+)', '[^']+', '([^']+)', "
    r"\[(\d+), (\d+), (\d+), (\d+), (\d+)\](.*)$", re.M,
)
TEAM = re.compile(r"\n    shortName: '([^']+)',")


def main():
    raw = INPUT.read_bytes()
    if hashlib.sha256(raw).hexdigest() != SOURCE_SHA256:
        raise ValueError('Expected the verified V2.3 preview, not the V2.2 file')
    data = json.loads(raw)
    source = {
        (p['team'], p['handle'], p['name'], p['src_role'], p['is_igl']): p
        for p in data['players']
    }
    if len(source) != len(data['players']) or len(source) != 240:
        raise ValueError('Duplicate or missing identities in the V2.3 snapshot')
    seeds = (ROOT / 'src/data/teams2026.ts').read_text(encoding='utf-8')
    active = seeds.split('const TEAM_SEEDS:', 1)[1].split('export const TEAMS_2026:', 1)[0]
    found = set()
    records = {}
    for block in re.split(r'\n  \{\n', active):
        team = TEAM.search(block)
        if not team:
            continue
        for id, handle, name, role, *rest in PLAYER.findall(block):
            old = list(map(int, rest[:5]))
            is_igl = bool(re.search(r'\{\s*reading:', rest[5]))
            info = source[(team.group(1), handle, name, role, is_igl)]
            if id in found or old != [info['old_dims'][d] for d in DIMS] or info['role'] != role:
                raise ValueError(f'Duplicate ID or changed anchor: {id}')
            found.add(id)
            if info['status'] != 'scored':
                continue
            records[id] = {
                'handle': handle,
                'stats': info['fused_dims'],
                'raw': int(round(info['raw_ovr'] * 100)),
                'overall': info['new_overall'],
                'intlRounds': int(info['intl_rounds']),
            }
    if len(found) != 240 or len(records) != 199:
        raise ValueError(f'Expected 240 identities and 199 scored, got {len(found)}, {len(records)}')
    # Keep one line per ID for auditable diffs.
    lines = [f'  "{id}": {json.dumps(row, ensure_ascii=False, separators=(",", ":"))}'
             for id, row in sorted(records.items())]
    blob = ('{\n' + ',\n'.join(lines) + '\n}\n').encode('utf-8')
    if '--check' in sys.argv:
        if OUTPUT.read_bytes().replace(b'\r\n', b'\n') != blob:
            raise ValueError('Runtime table does not reproduce from the verified preview')
    else:
        OUTPUT.write_bytes(blob)
    print(f'240 exact identities; 199 V2.3 rows; projection {hashlib.sha256(blob).hexdigest()}')


if __name__ == '__main__':
    main()
