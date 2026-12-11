import argparse
from collections import Counter, defaultdict
from csv import DictWriter
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import re

import duckdb


ROOT = Path(__file__).resolve().parents[1]
ERA = ROOT / 'src/data/eras'
VERSION = 'fa192307'
DIGEST = 'fa192307683d87af32d690b5a3e31724eb392dcd68393e9dd2f49de53273f442'
SOURCE = f'https://vct-reference.com/vct-{VERSION}.duckdb'
# 四赛区启点赛及两个赛段、两站大师赛和全球冠军赛的 VLR 赛事 ID。
EVENTS = {
    2024: {1923, 1924, 1925, 1926, 1921, 1998, 2006, 2002, 2004, 1999, 2005, 2096, 2094, 2095, 2097},
    2025: {2275, 2276, 2274, 2277, 2281, 2359, 2347, 2379, 2380, 2282, 2499, 2500, 2498, 2501, 2283},
    2026: {2682, 2684, 2683, 2685, 2760, 2864, 2863, 2775, 2860, 2765, 2978, 2976, 2776, 2977, 2766},
}
MAP_IDS = set('abyss ascent bind breeze corrode fracture haven icebox lotus pearl split summit sunset'.split())
SAMPLE_TEAMS = {'hist-2024:edg', 'hist-2026:ag'}
# 正向比分按 VLR 页面左、右阵营排列。这里只用于校验和展示来源。
ANCHOR_GAMES = {
    ('598931', '245228'): ('pearl', 13, 5), ('598931', '245229'): ('split', 13, 11),
    ('642914', '257927'): ('breeze', 13, 15),
    ('298835', '157961'): ('breeze', 12, 14), ('298835', '157962'): ('split', 6, 13),
    ('298835', '157963'): ('icebox', 13, 8), ('298835', '157964'): ('ascent', 14, 16),
    ('378829', '180435'): ('haven', 6, 13), ('378829', '180436'): ('sunset', 13, 4),
    ('378829', '180437'): ('lotus', 13, 9), ('378829', '180438'): ('bind', 11, 13),
    ('378829', '180439'): ('abyss', 13, 9),
}
# VLR 赛事索引收录的额外表演赛（含全明星赛），逐场比赛页已复核。
EXHIBITIONS = {
    1921: '321373', 1999: '359463', 2281: '450589', 2282: '507067',
    2498: '538583', 2499: '536176', 2500: '530514', 2501: '536985',
}
# VLR 单图页的攻、防和加时得分。两场的冻结逐回合数与最终比分不符。
ROUND_FIELDS = ('attack0', 'defense0', 'overtime0', 'attack1', 'defense1', 'overtime1')
VLR_SIDE_SCORES = {
    ('530356', '231313'): (3, 4, 0, 8, 5, 0),
    ('542212', '233445'): (7, 5, 1, 7, 5, 3),
}
# 这两场的禁选表头与赛方公布的图池冲突，完赛图已逐一核对。
VETO_POOL_CONFLICTS = {'511577', '659478'}


def save_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, sort_keys=True, indent=2) + '\n', encoding='utf-8', newline='\n')


def save_csv(path, entries):
    with path.open('w', encoding='utf-8-sig', newline='') as file:
        if entries:
            writer = DictWriter(file, entries[0].keys())
            writer.writeheader()
            writer.writerows(entries)


def read_rows(db):
    ids = ','.join(map(str, sorted(set.union(*EVENTS.values()))))
    relation = db.sql(f'''
        WITH round_totals AS (
            SELECT match_id, game_id, count(*) AS rounds_listed, count(DISTINCT round_num) AS unique_rounds,
                count(*) FILTER (WHERE winner_team=0 AND round_num<=24 AND side='attack') AS attack0,
                count(*) FILTER (WHERE winner_team=0 AND round_num<=24 AND side='defense') AS defense0,
                count(*) FILTER (WHERE winner_team=0 AND round_num>24) AS overtime0,
                count(*) FILTER (WHERE winner_team=1 AND round_num<=24 AND side='attack') AS attack1,
                count(*) FILTER (WHERE winner_team=1 AND round_num<=24 AND side='defense') AS defense1,
                count(*) FILTER (WHERE winner_team=1 AND round_num>24) AS overtime1
            FROM rounds GROUP BY match_id, game_id
        )
        SELECT m.season AS year, m.event_id, m.event, m.series_text AS stage, m.region AS event_region,
            m.utc_timestamp, m.patch, m.match_id, m.url, m.event_url, m.veto, m.format, m.status, m.listing_status,
            m.is_showmatch, m.score0 AS series0, m.score1 AS series1, m.team0_id, m.team1_id,
            l.team_name AS team0, r.team_name AS team1, g.game_id, lower(trim(g.map_name)) AS map_id,
            g.score0, g.score1, g.duration, rt.rounds_listed, rt.unique_rounds,
            rt.attack0, rt.defense0, rt.overtime0, rt.attack1, rt.defense1, rt.overtime1
        FROM matches m LEFT JOIN maps g USING (match_id)
        LEFT JOIN round_totals rt USING (match_id, game_id)
        LEFT JOIN teams l ON m.team0_id=l.team_id LEFT JOIN teams r ON m.team1_id=r.team_id
        WHERE m.event_id IN ({ids})
        ORDER BY m.season, m.utc_timestamp, m.match_id, g.game_id
    ''')
    return [dict(zip(relation.columns, row)) for row in relation.fetchall()]


def link_teams(matches, team_index):
    identities = {}
    checks = Counter()
    for year in EVENTS:
        season = json.loads((ERA / f'season-{year}.json').read_text(encoding='utf-8'))
        for region in season['regions']:
            ids_by_slug = defaultdict(list)
            for stage in region['stages']:
                for fixture in stage['fixtures']:
                    source = matches[fixture['sourceId']][0]
                    assert source['year'] == year and source['event_region'] == ('China' if region['region'] == 'CN' else region['region'])
                    pair = {source['team0_id'], source['team1_id']}
                    for slug in (fixture['a'], fixture['b']):
                        ids_by_slug[slug].append(pair)
            by_slug = {}
            for team in region['teams']:
                slug = team['id']
                (vlr_id,) = set.intersection(*ids_by_slug[slug])
                by_slug[slug] = vlr_id
                name, url = team_index[vlr_id]
                assert url.startswith(f'/team/{vlr_id}/'), (vlr_id, url)
                identities[f'hist-{year}:{slug}'] = {
                    'year': year, 'region': region['region'], 'team_name': team['name'], 'vlr_id': vlr_id,
                    'vlr_name': name, 'team_source': f'https://www.vlr.gg{url}', 'roster_version': season['version'],
                }
            for stage in region['stages']:
                for fixture in stage['fixtures']:
                    verified = {by_slug[fixture['a']], by_slug[fixture['b']]}
                    source = matches[fixture['sourceId']][0]
                    assert verified == {source['team0_id'], source['team1_id']}, fixture
                    checks[year, region['region']] += 1
    assert len({(t['year'], t['vlr_id']) for t in identities.values()}) == len(identities)
    return identities, checks


def stats(samples):
    return len(samples), sum(won > lost for won, lost, _ in samples), sum(won for won, _, _ in samples), sum(won + lost for won, lost, _ in samples)


def mastery(samples, other):
    maps, wins, rounds_won, rounds = stats(samples)
    other_maps, other_wins, other_rounds_won, other_rounds = stats(other)
    prior_maps = Fraction(other_wins, other_maps) if other_maps else Fraction(1, 2)
    prior_rounds = Fraction(other_rounds_won, other_rounds) if other_rounds else Fraction(1, 2)
    map_rate = (wins + 5 * prior_maps) / (maps + 5)
    round_rate = (rounds_won + 100 * prior_rounds) / (rounds + 100)
    return int(55 + 24 * map_rate + 16 * round_rate + Fraction(1, 2))


def game_status(row, has_rounds):
    if row['utc_timestamp'].year != row['year']:
        return '非当年赛果'
    status = f'{row["status"]} {row["listing_status"]}'.lower()
    if re.search(r'forfeit|walkover|technical|admin win', status):
        return '技术判胜'
    if row['is_showmatch'] or row['status'] != 'final' or row['listing_status'] != 'Completed':
        return '非正式完赛'
    if not row['game_id'] or row['score0'] is None or row['score1'] is None:
        return '没有逐图比分'
    high, low = sorted((row['score0'], row['score1']), reverse=True)
    if low < 0 or not ((high == 13 and low <= 11) or (high >= 14 and high - low == 2)):
        return '比分未达到完赛条件'
    duration = row['duration'] or ''
    if low == 0 and not has_rounds and not (re.fullmatch(r'(?:\d+:)?\d+:\d+', duration) and any(c in '123456789' for c in duration)):
        return '13–0 缺实战佐证'
    assert row['map_id'] in MAP_IDS and row['team0'] and row['team1'] and row['team0_id'] != row['team1_id'], row
    return '纳入'


def veto_actions(veto):
    actions = {}
    for clue in veto or []:
        picked = re.search(r'\b(ban|pick)\s+(\w+)$', clue, flags=re.I)
        remaining = re.fullmatch(r'(\w+) remains', clue, flags=re.I)
        if picked:
            actions[picked[2].lower()] = picked[1].lower()
        elif remaining:
            actions[remaining[1].lower()] = 'remains'
    return actions


def zero_sample_reason(map_id, series):
    if not series or any(not complete for complete, _, _ in series):
        return 'unverified'
    actions = [veto.get(map_id) for _, _, veto in series]
    if any(veto_complete and veto.get(map_id) in ('pick', 'remains') for _, veto_complete, veto in series):
        return 'unplayed'
    if any(not veto_complete for _, veto_complete, _ in series):
        return 'no-samples'
    return 'banned' if 'ban' in actions else 'outside-pool'


def generate(db, sample):
    matches = defaultdict(list)
    for row in read_rows(db):
        assert row['event_id'] in EVENTS[row['year']]
        matches[row['match_id']].append(row)
    assert {rows[0]['event_id'] for rows in matches.values()} == set.union(*EVENTS.values())
    team_index = {id_: (name, url) for id_, name, url in db.sql('SELECT team_id, team_name, team_url FROM teams').fetchall()}
    identities, checks = link_teams(matches, team_index)
    selected = {key: team for key, team in identities.items() if not sample or key in SAMPLE_TEAMS}
    team_keys = {(team['year'], team['vlr_id']): key for key, team in selected.items()}
    linked = {(team['year'], team['vlr_id']) for team in identities.values()}
    by_team = defaultdict(lambda: defaultdict(list))
    team_series = defaultdict(list)
    unmapped = defaultdict(lambda: {'matches': set(), 'maps': 0, 'events': set()})
    audit, exclusions = [], []
    anchors, event_maps = {}, defaultdict(set)
    event_labels = {}
    for match_id, rows in matches.items():
        match = rows[0]
        year = match['year']
        if not any((year, match[side]) in team_keys for side in ('team0_id', 'team1_id')) and sample:
            continue
        base = {k: match[k] for k in ('year', 'event_id', 'event', 'stage', 'event_region', 'patch', 'match_id', 'team0_id', 'team0', 'team1_id', 'team1')}
        base['datetime_utc'] = match['utc_timestamp'].isoformat() + 'Z'
        base['event_source'] = f'https://www.vlr.gg{match["event_url"]}'
        event_labels[match['event_id']] = {k: base[k] for k in ('year', 'event_id', 'event', 'event_region')}
        match_url = match['url'].rstrip('/')
        score0 = score1 = 0
        seen = {}
        played = set()
        for row in rows:
            game_id = row['game_id']
            map_id = row['map_id']
            if game_id in seen:
                assert row == seen[game_id], (match_id, game_id, '重复且内容不一致')
                continue
            seen[game_id] = row
            game_source = f'{match_url}/?game={game_id}' if game_id else match_url
            a, b = row['score0'], row['score1']
            splits = None
            split_source = None
            has_rounds = a is not None and b is not None and row['rounds_listed'] == row['unique_rounds'] == a + b
            if has_rounds:
                observed = tuple(row[field] for field in ROUND_FIELDS)
                has_rounds = (sum(observed[:3]), sum(observed[3:])) == (a, b)
                if has_rounds:
                    splits, split_source = observed, SOURCE
            verified_split = VLR_SIDE_SCORES.get((match_id, game_id))
            if verified_split:
                assert (sum(verified_split[:3]), sum(verified_split[3:])) == (a, b)
                splits, split_source = verified_split, game_source
            status = game_status(row, has_rounds)
            entry = {**base, 'game_id': game_id, 'map_id': map_id, 'score0': a, 'score1': b, 'source': game_source, 'status': status}
            if status != '纳入':
                exclusions.append(entry)
                continue
            score0 += a > b
            score1 += b > a
            played.add(map_id)
            audit.append({**entry, 'duration': row['duration'], 'rounds_listed': row['rounds_listed'],
                          **dict(zip(ROUND_FIELDS, splits or (None,) * len(ROUND_FIELDS))), 'split_source': split_source})
            event_maps[year].add(map_id)
            prefer = (match_id, game_id) in ANCHOR_GAMES
            if prefer:
                anchors[match_id, game_id] = (map_id, a, b)
            for team_id, won, lost in ((row['team0_id'], a, b), (row['team1_id'], b, a)):
                key = team_keys.get((year, team_id))
                if key:
                    by_team[key][map_id].append((won, lost, (not prefer, game_source)))
                elif (year, team_id) not in linked:
                    club = unmapped[year, team_id]
                    club['matches'].add(match_id)
                    club['events'].add(row['event_id'])
                    club['maps'] += 1
        complete = score0 + score1 > 0 and (score0, score1) == (match['series0'], match['series1'])
        if match['listing_status'] == 'Completed' and not complete:
            exclusions.append({**base, 'game_id': None, 'map_id': None, 'score0': match['series0'],
                               'score1': match['series1'], 'source': match_url, 'status': '纳入的逐图胜场与系列比分不符'})
        played_names = {row['map_id'] for row in seen.values()}
        veto = veto_actions(match['veto'])
        selected_maps = {map_id for map_id, action in veto.items() if action in ('pick', 'remains')}
        veto_complete = len(veto) == 7 and played <= selected_maps and match_id not in VETO_POOL_CONFLICTS
        for side in ('team0_id', 'team1_id'):
            key = team_keys.get((year, match[side]))
            if key:
                team_series[key].append((complete, veto_complete, veto))
        for map_id in sorted(selected_maps - played_names):
            full = match['format'] == f'Bo{score0 + score1}' or match_id in VETO_POOL_CONFLICTS
            # 该场 VLR 地图导航为未打决胜图保留了一个可查 ID。
            game_id = '276587' if (match_id, map_id) == ('712833', 'sunset') else None
            exclusions.append({**base, 'game_id': game_id, 'map_id': map_id, 'score0': None, 'score1': None,
                               'source': match_url, 'status': '禁选记录与实战图名有差异' if full else '禁选列出但未记录实战'})

    assert anchors == ANCHOR_GAMES, anchors
    assert not any(row['match_id'] == '712833' and row['game_id'] == '276587' for row in audit)
    if not sample:
        assert any(row['match_id'] == '712833' and row['game_id'] == '276587' for row in exclusions)
        for event_id, match_id in EXHIBITIONS.items():
            assert match_id not in matches
            exclusions.append({**event_labels[event_id], 'stage': '表演赛', 'patch': None, 'match_id': match_id,
                               'team0_id': None, 'team0': None, 'team1_id': None, 'team1': None, 'datetime_utc': None,
                               'event_source': f'https://www.vlr.gg/event/matches/{event_id}/',
                               'game_id': None, 'map_id': None, 'score0': None, 'score1': None,
                               'source': f'https://www.vlr.gg/{match_id}', 'status': '赛事索引里的非正赛'})
    output = {}
    zero_samples = []
    coverage = defaultdict(Counter)
    for key, team in selected.items():
        team_maps = by_team[key]
        assert team_maps, key
        output[key] = {}
        totals = coverage[team['year'], team['region']]
        totals.update(teams=1, expected=len(event_maps[team['year']]), covered=len(team_maps))
        for map_id in sorted(event_maps[team['year']]):
            samples = team_maps.get(map_id)
            if not samples:
                series = team_series[key]
                zero_samples.append({'team_id': key, 'map_id': map_id, 'reason': zero_sample_reason(map_id, series),
                                     'series_checked': len(series), 'series_complete': sum(complete for complete, _, _ in series), **team})
                continue
            other = [record for name, rows in team_maps.items() if name != map_id for record in rows]
            output[key][map_id] = {'score': mastery(samples, other), 'samples': len(samples), 'source': min(row[2] for row in samples)[1]}
            totals.update(samples=len(samples), small_samples=int(len(samples) < 5))
    unmatched = [
        {'year': year, 'vlr_id': team_id, 'vlr_name': team_index[team_id][0],
         'team_source': 'https://www.vlr.gg' + team_index[team_id][1], 'matches': len(club['matches']),
         'maps': club['maps'], 'event_ids': ' '.join(map(str, sorted(club['events'])))}
        for (year, team_id), club in sorted(unmapped.items())
    ]
    return output, audit, exclusions, zero_samples, [
        {'year': year, 'region': region, **totals, 'schedule_fixtures_cross_checked': checks[year, region]}
        for (year, region), totals in sorted(coverage.items())
    ], selected, unmatched


def main():
    parser = argparse.ArgumentParser(description='从冻结的 VCT Reference 快照复跑 2024–2026 地图熟练度。')
    parser.add_argument('snapshot', type=Path)
    parser.add_argument('audit_dir', type=Path)
    parser.add_argument('--output', type=Path, default=ERA / 'historical-map-mastery.json')
    parser.add_argument('--sample', action='store_true', help='只生成 2024 EDG 与 2026 AG 两队的数据。')
    args = parser.parse_args()
    digest = sha256(args.snapshot.read_bytes()).hexdigest()
    if digest != DIGEST:
        parser.error(f'快照 SHA-256 不符，实测 {digest}，预期 {DIGEST}')
    with duckdb.connect(str(args.snapshot), read_only=True) as db:
        teams, evidence, exclusions, zero_samples, coverage, identities, unmatched = generate(db, args.sample)
    args.audit_dir.mkdir(parents=True, exist_ok=True)
    reasons = defaultdict(dict)
    for row in zero_samples:
        reasons[row['team_id']][row['map_id']] = row['reason']
    save_json(args.output, {'version': VERSION, 'teams': teams, 'zeroSamples': reasons})
    save_csv(args.audit_dir / 'maps.csv', evidence)
    save_csv(args.audit_dir / 'excluded.csv', exclusions)
    save_csv(args.audit_dir / 'zero-samples.csv', zero_samples)
    save_csv(args.audit_dir / 'teams.csv', [{'team_id': key, **row} for key, row in identities.items()])
    save_csv(args.audit_dir / 'unmapped-teams.csv', unmatched)
    save_json(args.audit_dir / 'coverage.json', {'version': VERSION, 'sha256': digest, 'source': SOURCE,
                                                'events': {year: sorted(ids) for year, ids in EVENTS.items()},
                                                'maps': len(evidence), 'matches': len({row['match_id'] for row in evidence}),
                                                'missing_side_splits': sum(row['split_source'] is None for row in evidence),
                                                'vlr_side_splits': sum(row['split_source'] == row['source'] for row in evidence),
                                                'zero_sample_reasons': dict(Counter(row['reason'] for row in zero_samples)),
                                                'exclusions': dict(Counter(row['status'] for row in exclusions)),
                                                'coverage': coverage})
    print(f'{VERSION} · {len(teams)} 个赛季战队 · {len(evidence)} 张实战图 · {len(zero_samples)} 个零样本组合')


if __name__ == '__main__':
    main()
