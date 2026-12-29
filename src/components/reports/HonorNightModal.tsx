import { useMemo } from 'react';
import { Award, Crown, FastForward, Flame, TrendingDown, TrendingUp, Trophy, X } from 'lucide-react';
import { internationalAwardLabel, internationalVenue } from '../../data/eras/internationalVenues';
import { useCareerStore } from '../../store';
import { dynastyDigest } from '../../store/dynastyChronicle';
import { ANNUAL_KINDS, HONOR_NAMES, POSITION_NAMES } from '../../store/playerHonors';
import { rivalries, storyMatchLabel, type StoryMatch } from '../../store/rivalryIndex';
import { computeStageFate } from '../../store/stageFate';
import { useCoachDialog } from '../lobby/useCoachDialog';
import { useOpenReport } from './MatchReportDialog';

interface HonorNightModalProps {
  year: number;
  onClose: () => void;
  onOpenAwards: (year: number) => void;
}

const awardTitle = (kind: keyof typeof HONOR_NAMES, pos?: keyof typeof POSITION_NAMES) =>
  HONOR_NAMES[kind] + (pos ? ` · ${POSITION_NAMES[pos]}` : '');

export function HonorNightModal({ year, onClose, onOpenAwards }: HonorNightModalProps) {
  const dialog = useCoachDialog();
  const openReport = useOpenReport();
  const state = useCareerStore();
  const team = state.userTeamId ? state.teams[state.userTeamId] : undefined;

  const digest = useMemo(
    () => (team ? dynastyDigest(state, team) : undefined),
    [team, state.matchReports, state.playerHonors, state.championshipHistory, state.seasonYear],
  );
  const rivalList = useMemo(
    () => (team ? rivalries(state, team.id) : []),
    [team, state.matchReports, state.playerHonors, state.seasonYear],
  );
  const fate = useMemo(() => computeStageFate(state), [state]);

  const seasonEra = digest?.eras.find((e) => e.year === year) ?? digest?.eras[0];
  const record = state.championshipHistory.find((r) => r.seasonYear === year);
  const city = internationalVenue(year, 'CHAMPIONS_SHANGHAI', record?.format2027).city;

  // Curate up to 3 signature matches of the year (title final, key loss, top rival clash)
  const keyMatches = useMemo(() => {
    const picked: Array<{ tag: string; match: StoryMatch }> = [];
    const seen = new Set<string>();
    const add = (tag: string, m?: StoryMatch) => {
      if (!m || seen.has(m.key)) return;
      seen.add(m.key);
      picked.push({ tag, match: m });
    };
    const yearCups = (seasonEra?.cups ?? []).filter((c) => c.match);
    if (yearCups.length > 0) {
      const topCup = yearCups[yearCups.length - 1]!;
      add('夺冠之战', topCup.match);
    }
    const yearRivalMatch = rivalList
      .flatMap((r) => r.moments)
      .find((m) => m.report.year === year);
    if (yearRivalMatch) add('宿敌焦点战', yearRivalMatch);
    if (seasonEra?.loss) add('关键生死战', seasonEra.loss);
    // Fallback to latest completed match of that year if none above matched
    if (picked.length === 0 && digest) {
      const latest = [...digest.rows].reverse().find((r) => r.report.year === year);
      if (latest) add('年度代表战', latest);
    }
    return picked.slice(0, 3);
  }, [seasonEra, rivalList, digest, year]);

  // Curate year awards (FMVP / Region MVP / First Team / Rookie)
  const awards = useMemo(() => {
    const region = team?.region ?? 'CN';
    const people = Object.values(state.playerHonors?.players ?? {});
    const list = people.flatMap((p) =>
      p.awards
        .filter((a) => a.year === year && (a.kind === 'fmvp' || (ANNUAL_KINDS.has(a.kind) && a.region === region)))
        .map((a) => ({ person: p, award: a })),
    );
    const rank = ['fmvp', 'regionMvp', 'firstTeam', 'rookie'];
    list.sort((a, b) => rank.indexOf(a.award.kind) - rank.indexOf(b.award.kind));
    return list.slice(0, 6);
  }, [state.playerHonors, team?.region, year]);

  // Curate team 6-stat growth deltas from seasonReview (if available for this year)
  const growthRows = useMemo(() => {
    const rev = state.seasonReview;
    if (!rev || rev.year !== year) return [];
    return [...rev.players]
      .filter((p) => !p.retired)
      .sort((a, b) => (b.after.rating - b.before.rating) - (a.after.rating - a.before.rating));
  }, [state.seasonReview, year]);

  return (
    <dialog
      ref={dialog}
      data-testid="honor-night-modal"
      aria-labelledby="honor-night-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="fixed inset-0 m-auto max-h-[92dvh] w-[min(56rem,96vw)] overflow-y-auto rounded-board border border-amber-400/50 bg-void p-0 text-ink shadow-2xl backdrop:bg-black/80"
    >
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-amber-400/30 bg-gradient-to-r from-panel via-raised to-panel px-5 py-4">
        <div className="min-w-0 space-y-1">
          <p className="flex items-center gap-1.5 font-mono text-xs font-bold tracking-widest text-amber-300 uppercase">
            <Crown className="h-4 w-4" aria-hidden="true" />
            <span>{year} VCT 赛季荣誉夜 · HONOR NIGHT</span>
          </p>
          <h2 id="honor-night-title" className="vct-display text-xl font-black text-ink sm:text-2xl">
            {team?.shortName ?? '本队'} · {year} 赛季终章回响
          </h2>
          <p className="text-xs text-copy">
            只读年度典礼，随时可跳过；浏览战报或荣誉榜绝不推进赛程、绝不修改余额或存档。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="honor-night-skip"
            data-dialog-start
            onClick={onClose}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-board border border-rule bg-panel px-3.5 text-xs font-bold text-ink hover:bg-hover"
          >
            <FastForward className="h-3.5 w-3.5" aria-hidden="true" />
            <span>跳过荣誉夜</span>
          </button>
          <button
            type="button"
            aria-label="关闭荣誉夜"
            onClick={onClose}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-board border border-line bg-panel text-muted hover:text-ink"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="space-y-4 p-4 sm:p-5">
        {/* 1. Season Final Standing & Fate */}
        <section className="rounded-board border border-amber-400/35 bg-panel p-4" aria-label="年度最终定格成绩">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-1">
              <span className="inline-flex items-center gap-1 rounded bg-amber-400/20 px-2 py-0.5 text-xs font-bold text-amber-200">
                <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                {fate?.badge ?? '赛季定格'}
              </span>
              <h3 className="text-base font-black text-ink">
                {record
                  ? `${team?.shortName ?? '本队'} 最终定格：${record.userPlacement}`
                  : seasonEra
                    ? `${year} 赛季战绩：${seasonEra.wins} 胜 ${seasonEra.matches - seasonEra.wins} 负`
                    : `${year} 赛季已收官`}
              </h3>
              {record && (
                <p className="text-xs text-copy">
                  {year} {city}全球冠军：{record.championShortName}
                  {record.userSeasonTrophies?.length
                    ? ` · 本队荣誉：${record.userSeasonTrophies.map((t) => internationalAwardLabel(year, t)).join(' / ')}`
                    : ''}
                </p>
              )}
            </div>
            <button
              type="button"
              data-testid="honor-night-open-awards"
              onClick={() => {
                onClose();
                onOpenAwards(year);
              }}
              className="circuit-cta inline-flex min-h-11 items-center gap-1.5 px-4 text-xs font-black"
            >
              <Award className="h-4 w-4" aria-hidden="true" />
              <span>直达 {year} 完整荣誉榜</span>
            </button>
          </div>
        </section>

        {/* 2. Key Matches of the Season */}
        <section className="rounded-board border border-line bg-panel p-4" aria-label="年度关键战回顾">
          <h3 className="mb-2.5 flex items-center gap-1.5 text-sm font-black text-ink">
            <Flame className="h-4 w-4 text-attack" aria-hidden="true" />
            <span>本队年度关键战</span>
          </h3>
          {keyMatches.length > 0 ? (
            <ul className="space-y-2">
              {keyMatches.map(({ tag, match }) => (
                <li
                  key={match.key}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-line bg-void/60 px-3 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <span className="mr-2 rounded bg-hover px-1.5 py-0.5 font-bold text-amber-200">{tag}</span>
                    <strong className={match.won ? 'text-good' : 'text-attack'}>
                      {match.won ? '胜' : '负'} {match.score.join(':')} vs {match.foeName}
                    </strong>
                    <span className="ml-2 text-muted">{storyMatchLabel(match)}</span>
                  </div>
                  {openReport && (
                    <button
                      type="button"
                      data-testid="honor-night-match-report"
                      onClick={() => openReport(match.report, true)}
                      className="circuit-link min-h-11 px-3 text-xs"
                    >
                      查看战报
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted">本赛季暂无完整可核实的系列赛战报记录。</p>
          )}
        </section>

        {/* 3. Season Award Winners */}
        <section className="rounded-board border border-line bg-panel p-4" aria-label="年度奖项得主">
          <h3 className="mb-2.5 flex items-center gap-1.5 text-sm font-black text-ink">
            <Award className="h-4 w-4 text-amber-300" aria-hidden="true" />
            <span>{year} 年度荣誉焦点</span>
          </h3>
          {awards.length > 0 ? (
            <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {awards.map(({ person, award }) => (
                <li
                  key={`${person.id}:${award.id}`}
                  className="rounded-control border border-amber-400/25 bg-void/60 p-2.5 text-xs"
                >
                  <div className="font-bold text-amber-200">{awardTitle(award.kind, award.position)}</div>
                  <div className="mt-0.5 flex items-baseline justify-between gap-2">
                    <strong className="text-sm text-ink">{award.handle}</strong>
                    <span className="text-muted">{award.club.shortName}</span>
                  </div>
                  {award.acs !== undefined && (
                    <div className="mt-0.5 font-mono text-[11px] text-good tabular-nums">
                      {award.acs.toFixed(1)} ACS
                    </div>
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-xs text-muted">本赛区年度个人奖项待完整战报达标后颁发，绝不虚构数据。</p>
          )}
        </section>

        {/* 4. Team 6-Stat Growth Risers & Fallers */}
        <section className="rounded-board border border-line bg-panel p-4" aria-label="本队六维成长涨跌榜">
          <h3 className="mb-2.5 flex items-center gap-1.5 text-sm font-black text-ink">
            <TrendingUp className="h-4 w-4 text-good" aria-hidden="true" />
            <span>本队成长涨跌榜</span>
          </h3>
          {growthRows.length > 0 ? (
            <ul className="grid gap-2 sm:grid-cols-2">
              {growthRows.map((p) => {
                const delta = p.after.rating - p.before.rating;
                return (
                  <li
                    key={p.id}
                    className="flex items-center justify-between gap-2 rounded-control border border-line bg-void/60 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <strong className="text-ink">{p.handle}</strong>
                      <span className="ml-2 text-muted">{p.age} 岁 · POT {p.potential}</span>
                    </div>
                    <div className="flex items-center gap-1.5 font-mono font-bold tabular-nums">
                      <span className="text-copy">OVR {p.before.rating} → {p.after.rating}</span>
                      <span className={delta > 0 ? 'text-good' : delta < 0 ? 'text-warn' : 'text-muted'}>
                        {delta > 0 ? <TrendingUp className="inline h-3.5 w-3.5" /> : delta < 0 ? <TrendingDown className="inline h-3.5 w-3.5" /> : null}
                        {' '}
                        {delta > 0 ? `+${delta}` : delta}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-xs text-muted">完成赛季跨年结算后，将在此展示本队选手六维成长涨跌明细。</p>
          )}
        </section>
      </div>
    </dialog>
  );
}
