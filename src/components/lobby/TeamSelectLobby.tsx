import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  ArrowDownUp,
  ArrowRight,
  Check,
  ChevronDown,
  Columns2,
  ChevronRight,
  Eye,
  FolderOpen,
  Globe2,
  Play,
  Search,
  Trash2,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import {
  REGIONS,
  REGIONS_BY_ID,
  TEAMS_2026,
  contractedPlayers,
  getTeamAverageRating,
} from '../../data';
import { projectTeam } from '../../store/playerEditor';
import { calibrateOpeningTeam } from '../../data/prospectCalibration';
import { isRecoverySlot } from '../../store/storage';
import { SaveTransferButton } from './SaveTransfer';
import { SaveMigrationGuide } from './SiteCompliance';
import { AiTransferActivity } from './AiTransferActivity';
import { CommunityGroup } from './CommunityGroup';
import { getTeamIglStats } from '../../engine/IglModifiers';
import { useCareerStore } from '../../store';
import type { PlayerRole, RegionId, SaveSlotMeta, SeasonGroup, Team } from '../../types';
import { ClubMark } from './ClubMark';
import { loadPanel } from '../loadPanel';
const ClubComparison = loadPanel(() => import('./ClubComparison').then(m=>m.ClubComparison));
import { GrassrootsEntry } from './challengers/GrassrootsEntry';
import { useCoachDialog } from './useCoachDialog';
import './coachroom.css';
import { getTeamAverageMapMastery } from '../../data';
import { historicalEdition, load2027Edition, SEASON_YEARS, type CoachingEdition } from '../../data/eras/historicalSeasons';

interface TeamSelectLobbyProps {
  onEditionChange?: (edition: CoachingEdition) => void;
  onInspectTeam: (team: Team) => void;
}

type TeamSortMode = 'OVR_DESC' | 'OVR_ASC' | 'MASTERY_DESC' | 'DEFAULT';

const roles: Record<PlayerRole, string> = {
  Duelist: '决斗', Initiator: '先锋', Controller: '控场', Sentinel: '哨位', Flex: '自由人',
};

function clubColor(team: Team) {
  return { '--club-color': team.primaryColor } as CSSProperties;
}

function SelectionSheet({ team, average, historical, onInspect, onStart }: {
  team: Team;
  average?: number | null;
  historical: ReturnType<typeof historicalEdition> | null;
  onInspect: () => void;
  onStart: () => void;
}) {
  const igl = getTeamIglStats(team);

  return (
    <div className="selection-sheet" style={clubColor(team)}>
      <div className="selection-identity">
        <ClubMark team={team}/>
        <div className="min-w-0">
          <p className="text-caption text-muted">{REGIONS_BY_ID[team.region].shortName} · {team.group}{!historical && (team.isPartner ? ' · 合作席位' : ' · 客座 / 晋升')}</p>
          <h3 className="club-name">{team.name}</h3>
        </div>
        <div className="ovr-stat"><strong>{getTeamAverageRating(team)}</strong><span>OVR</span></div>
      </div>
      <div className="selection-operations">
        <button type="button" onClick={onInspect} className="circuit-link"><Eye size={16}/>查看阵容</button>
        <button type="button" onClick={onStart} className="new-career circuit-cta">
          开始生涯 · {historical?.year ?? 2026}
          <ArrowRight aria-hidden="true" size={16}/>
        </button>
      </div>
      <div className="selection-detail">
        <dl className="selection-numbers">
          <div><dt>进攻</dt><dd>{team.attackRating.toFixed(1)}</dd></div>
          <div><dt>防守</dt><dd>{team.defenseRating.toFixed(1)}</dd></div>
          <div><dt>图池均熟</dt><dd>{average ?? '—'}</dd></div>
          <div><dt>预算</dt><dd>${(team.budget / 1000).toFixed(0)}K</dd></div>
        </dl>
        <h4 className="flex items-center justify-between text-caption text-muted"><span>首发阵容</span><span>游戏内评分</span></h4>
        <ul className="selection-roster">
          {team.roster.map((player, i) => <li key={player.id}>
            <span className="player-slot">{String(i + 1).padStart(2, '0')}</span>
            <strong>{player.handle}{player.isIgl && <> <span role="img" aria-label="队内指挥 IGL">IGL</span></>}</strong>
            <span>{roles[player.role]}</span>
            <b>{player.rating}</b>
          </li>)}
        </ul>
        {team.reserves?.map(p => <p key={p.id} className="text-caption text-muted">
          签约替补 · {p.handle} · {roles[p.role]} {p.rating}
        </p>)}
        <p className="flex flex-wrap justify-between gap-1 py-2 text-caption text-muted">
          <span>指挥 · {igl.iglPlayer?.handle ?? '—'}</span>
          <span>{igl.iglPlayer ? `阅读 ${igl.reading}　战术 ${igl.calling}` : '指挥未标注'}</span>
        </p>
        {team.transferNotes && <p className="club-notes">{team.transferNotes}</p>}
      </div>
    </div>
  );
}

function DeleteSaveDialog({ slot, onCancel, onConfirm }: {
  slot: SaveSlotMeta;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}) {
  const dialog = useCoachDialog();
  const [pending, setPending] = useState(false);
  return (
    <dialog ref={dialog} aria-labelledby="delete-title" aria-describedby="delete-details"
      className="delete-save-dialog" onCancel={e => pending ? e.preventDefault() : onCancel()}>
      <h2 id="delete-title" className="text-lg font-bold">删除这份生涯存档？</h2>
      <div id="delete-details" className="my-4 space-y-2">
        <p className="wrap-anywhere font-semibold">{slot.seasonYear} · {slot.teamShortName} · {slot.summaryLabel}</p>
        <p className="text-sm text-muted">更新于 {new Date(slot.updatedAt).toLocaleString()}</p>
        <p className="text-sm text-attack">本地进度将被永久删除，无法恢复。</p>
      </div>
      <div className="flex flex-wrap justify-between gap-3">
        <button type="button" disabled={pending} data-dialog-start className="circuit-link bg-raised px-5" onClick={onCancel}>取消</button>
        <button type="button" disabled={pending} className="circuit-cta px-4" onClick={() => {
          setPending(true);
          void onConfirm();
        }}>{pending ? '正在删除…' : '确认删除存档'}</button>
      </div>
    </dialog>
  );
}

export function TeamSelectLobby({ onInspectTeam, onEditionChange }: TeamSelectLobbyProps) {
  const [edition, setEdition] = useState<CoachingEdition>('classic');
  const [editionLoad, setEditionLoad] = useState<'idle'|'loading'|'ready'|'failed'>('idle');
  const historical = edition === 'classic' ? null : historicalEdition(edition);
  const loadNewSeason=()=>{
    setEditionLoad('loading');
    void load2027Edition().then(()=>setEditionLoad('ready'),()=>setEditionLoad('failed'));
  };
  useEffect(() => { onEditionChange?.(edition); }, [edition, onEditionChange]);
  const defaults = useCareerStore(s => s.globalPlayerPatches);
  const eraTeams = useMemo(() => {
    const published = (historical ? historical.playableTeams : TEAMS_2026)
      .map(team => calibrateOpeningTeam(team, historical?.year ?? 2026));
    return defaults && Object.keys(defaults).length ? published.map(t => projectTeam(t, defaults)) : published;
  }, [historical, defaults]);
  const [archive,setArchive] = useState<typeof import('./teamMapMastery')>();
  useEffect(() => {
    if (historical && !archive) void import('./teamMapMastery').then(setArchive, () => setSaveNotice('历史图池暂不可用，请重新载入。'));
  }, [historical, archive]);
  const masteryByTeam = useMemo(() => new Map(eraTeams.map(team => [team.id,
    historical ? archive?.getTeamMapMastery(team).average : getTeamAverageMapMastery(team)
  ])), [eraTeams, historical, archive]);
  const changeEdition = (next: CoachingEdition) => {
    if(next===2027 && !historicalEdition(2027).playableTeams.length) loadNewSeason();
    setOffset(0); setShowAll(false); setEdition(next); setRegionFilter('ALL'); setGroupFilter('ALL'); setSearchQuery(''); setSelectedTeamId(next==='classic'?'xlg':'');
  };
  const [regionFilter, setRegionFilter] = useState<RegionId | 'ALL'>('ALL');
  const [groupFilter, setGroupFilter] = useState<SeasonGroup | 'ALL'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState<TeamSortMode>('OVR_DESC');
  const [selectedTeamId, setSelectedTeamId] = useState<string>('xlg');

  const startNewCareer = useCareerStore((s) => s.startNewCareer);
  const saveSlots = useCareerStore((s) => s.saveSlots);
  const refreshSaveSlots = useCareerStore((s) => s.refreshSaveSlots);
  const loadCareerFromSlot = useCareerStore((s) => s.loadCareerFromSlot);
  const deleteSaveSlot = useCareerStore((s) => s.deleteSaveSlot);

  useEffect(() => {
    void refreshSaveSlots();
  }, [refreshSaveSlots]);

  const filteredTeams = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    const matched = eraTeams.filter((team) => {
      if (regionFilter !== 'ALL' && team.region !== regionFilter) return false;
      if (groupFilter !== 'ALL' && team.group !== groupFilter) return false;
      if (!query) return true;
      return (
        team.name.toLowerCase().includes(query) ||
        team.shortName.toLowerCase().includes(query) ||
        team.id.toLowerCase().includes(query) ||
        (team.transferNotes?.toLowerCase().includes(query) ?? false) ||
        contractedPlayers(team).some((p) => p.handle.toLowerCase().includes(query))
      );
    });

    if (sortMode === 'DEFAULT') return matched;

    return [...matched].sort((a, b) => {
      if (sortMode === 'OVR_DESC') {
        const diff = getTeamAverageRating(b) - getTeamAverageRating(a);
        return diff !== 0 ? diff : b.budget - a.budget;
      }
      if (sortMode === 'OVR_ASC') {
        const diff = getTeamAverageRating(a) - getTeamAverageRating(b);
        return diff !== 0 ? diff : a.budget - b.budget;
      }
      const diff = (masteryByTeam.get(b.id) ?? -1) - (masteryByTeam.get(a.id) ?? -1);
      return diff !== 0 ? diff : getTeamAverageRating(b) - getTeamAverageRating(a);
    });
  }, [eraTeams, masteryByTeam, regionFilter, groupFilter, searchQuery, sortMode]);

  const [deleting, setDeleting] = useState<SaveSlotMeta | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [offset, setOffset] = useState(0);
  const [pageSize, setPageSize] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia?.('(max-width: 45rem)').matches ? 6 : 12);
  const listing = useRef<HTMLElement>(null);
  useEffect(() => {
    const narrow = window.matchMedia('(max-width: 45rem)');
    const resize = () => setPageSize(narrow.matches ? 6 : 12);
    resize();
    narrow.addEventListener('change', resize);
    return () => narrow.removeEventListener('change', resize);
  }, []);
  const page = Math.min(Math.floor(offset / pageSize), Math.max(0, Math.ceil(filteredTeams.length / pageSize) - 1));
  const first = page * pageSize;
  const visibleTeams = showAll ? filteredTeams : filteredTeams.slice(first, first + pageSize);

  function openPage(at: number, all = false) {
    setShowAll(all);
    setOffset(at);
    requestAnimationFrame(() => {
      listing.current?.focus({ preventScroll: true });
      listing.current?.scrollIntoView({ block: 'start' });
    });
  }

  const [compare, setCompare] = useState<Team | null>(null);
  const [saveNotice, setSaveNotice] = useState('');
  const launch = useRef<HTMLElement>(null);
  const selectedTeam = eraTeams.find(t => t.id === selectedTeamId) ?? filteredTeams[0];
  const previewOnly = !eraTeams.length;
  const year = historical?.year ?? 2026;

  function resetFilters() {
    setOffset(0);
    setRegionFilter('ALL');
    setGroupFilter('ALL');
    setSearchQuery('');
  }

  function choose(team: Team) {
    setCompare(null);
    setSelectedTeamId(team.id);
    if (window.matchMedia('(max-width: 61.99rem)').matches) {
      requestAnimationFrame(() => {
        launch.current?.focus({ preventScroll: true });
        launch.current?.scrollIntoView({ block: 'nearest' });
      });
    }
  }

  async function readSave(id: string) {
    setSaveNotice('正在读取…');
    try {
      if (!await loadCareerFromSlot(id)) setSaveNotice('此存档未能读取。请保留原存档，稍后重试。');
    } catch {
      setSaveNotice('读取失败，请检查浏览器是否允许本地存储。');
    }
  }

  return (
    <main className="career-start">
      <div className="mx-auto max-w-7xl career-layout">
        <section className={'save-strip'+(saveSlots.length?'':' empty-saves')} aria-labelledby="career-saves-title">
            <div className="portable-save-heading">
              <h2 id="career-saves-title"><FolderOpen size={17}/>{saveSlots.length ? '继续生涯 · ' : ''}本地生涯存档 ({saveSlots.length})</h2>
              <SaveTransferButton mode="import" label="导入存档"/>
            </div>
            <SaveMigrationGuide />
            {saveSlots.length ? <div className="save-scroll" role="list">
              {saveSlots.map(slot => (
                <div role="listitem" key={slot.slotId} className="save-row">
                  <div className="min-w-0">
                    <strong>{slot.teamShortName}</strong>
                    {isRecoverySlot(slot.slotId) && <span className="portable-backup">覆盖前备份</span>}
                    <span>{slot.seasonYear} · {slot.historical?.dynasty ? `王朝 · ${slot.historical.dynasty.openingYear} 开档 · ` : ''}{slot.summaryLabel}</span>
                    <time dateTime={slot.updatedAt}>更新于 {new Date(slot.updatedAt).toLocaleString()}</time>
                  </div>
                  <button type="button" className="circuit-link read-save" onClick={() => void readSave(slot.slotId)}>读取</button>
                  <SaveTransferButton mode="export" slotId={slot.slotId} label={`导出 ${slot.seasonYear} ${slot.teamShortName} 存档`}>导出</SaveTransferButton>
                  <button type="button" className="circuit-link remove-save" title="删除存档" aria-label={`删除 ${slot.seasonYear} ${slot.teamShortName} 存档`}
                    onClick={() => setDeleting(slot)}><Trash2 size={16}/></button>
                </div>
              ))}
            </div> : <p className="text-sm text-copy">此浏览器暂无已保存的生涯。</p>}
        </section>
        {deleting && <DeleteSaveDialog slot={deleting} onCancel={() => setDeleting(null)}
          onConfirm={async () => {
            try {
              const same = useCareerStore.getState().saveSlots.find(s => s.slotId === deleting.slotId);
              if (same?.updatedAt !== deleting.updatedAt) {
                setSaveNotice('该存档已变更，请重新核对。');
                return;
              }
              await deleteSaveSlot(deleting.slotId);
              setSaveNotice('已删除所选存档。');
              requestAnimationFrame(() => listing.current?.focus({ preventScroll: true }));
            } catch { setSaveNotice('删除失败，请重试。'); }
            finally { setDeleting(null); }
          }}/>}
        <p className="mb-3 text-sm text-copy empty:hidden" role="status">{saveNotice}</p>



        <header className="season-entry" aria-label="选择执教年份">
          <div className="season-cover">
            <p className="coach-kicker"><span aria-hidden="true" />新建生涯 · 选择执教年份</p>
            <h1>
              <span key={edition} className="hero-season">{year}</span>
              {edition===2027?'启点新纪元':previewOnly ? '赛前资料' : historical ? '历史赛季' : '经典模式'}
            </h1>
            <p className="entry-summary">
              {edition===2027 ? (editionLoad==='loading'?'正在加载 2027 独立赛季数据…':editionLoad==='failed'?'2027 数据加载失败，请重试。':'CN 12 队赛前名单，其他赛区为 2026 数据模拟投影；1 月待官宣席位使用合法占位。') : previewOnly ? '仅供查阅，阵容和赛历未核实完整，暂不开放执教。'
                : historical ? `从 ${year} 年启点赛开档，使用当年阵容与赛历。`
                : '经典模拟赛历 · 使用 2026 年底转会阵容，历史年份采用当年阵容与赛历。'}
            </p>
            {edition===2027&&editionLoad==='failed'&&<button type="button" className="circuit-cta" onClick={loadNewSeason}>重试加载</button>}
          </div>
          <div className="year-rail" role="group" aria-label="执教年份">
            {(['classic', ...SEASON_YEARS] as const).map((id) => (
              <button key={id} type="button" aria-pressed={edition === id} onClick={() => changeEdition(id)}>
                {id === 'classic' ? '经典数据库' : id}
              </button>
            ))}
          </div>
        </header>


        <details className="season-guide" key={edition} open={previewOnly}>
          <summary>
            <span>{previewOnly ? '赛区资料核验进度' : historical
              ? '历史赛制 · 晋级由本档成绩决定'
              : '经典赛制 · 模拟年份不等同于历史赛季'}</span>
            <span>{previewOnly ? '查看进度' : '赛季资料'}<ChevronDown size={15}/></span>
          </summary>
          <section className="season-facts" aria-label="赛季资料">
          {!historical && <div className="hero-facts grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex items-center gap-2.5 text-xs text-copy">
              <Globe2 className="h-4 w-4 text-muted" />
              <span>4 大赛区 48 队 · 240 名唯一转会新阵</span>
            </div>
            <div className="flex items-center gap-2.5 text-xs text-copy">
              <Users className="h-4 w-4 text-good" />
              <span>启点赛 + 圣地亚哥/伦敦 12 队大师赛</span>
            </div>
            <div className="flex items-center gap-2.5 text-xs text-copy">
              <Trophy className="h-4 w-4 text-warn" />
              <span>Stage 1 & 2 常规赛 + 冠军赛积分总榜</span>
            </div>
            <div className="flex items-center gap-2.5 text-xs text-copy">
              <ChevronRight className="h-4 w-4 text-info" />
              <span>上海全球冠军赛 16 队 GSL + 8 强双败</span>
            </div>
          </div>}
          {historical ? <>
            <p className="text-sm text-copy">可开档：{historical.playableTeams.length} 支队伍 / {historical.regions.filter((r)=>r.stage1).length} 个赛区。{edition===2027?'启点赛三败淘汰；两阶段杯赛；杯赛 II 前二及其余积分前二晋级奥斯汀。':historical.playableTeams.length>0?'从当年赛区启点赛开档。全球冠军赛每赛区由第二赛段季后赛前三和其余队伍中全年积分最高者晋级。':''}</p>
            <ul className="region-sheet grid gap-3 text-xs sm:grid-cols-2 xl:grid-cols-4">
              {historical.regions.map((r)=>(
                <li key={r.region} className="min-w-0 wrap-anywhere">
                  <span className="font-semibold text-ink">{REGIONS_BY_ID[r.region].nameZh}</span>
                  <p className="mt-1 text-copy">
                    {r.stage1 && edition===2027 ? `可开档 · ${r.teams.length} 队 · 启点赛与双杯赛` : r.stage1 ? `可开档 · ${r.teams.length} 队 · 第一赛段 ${r.stage1.fixtures.length} 场${r.stage2 ? `，第二赛段 ${r.stage2.fixtures.length} 场` : '；第二赛段待核'}`
                      : `${r.registration==='projected'?'赛前资料（非已完赛）':r.registration==='verified'?'已核参赛名单':'资料核验中'} · 已录 ${r.confirmedClubs.length || r.reportedTeamCount}${r.expectedTeamCount ? ` / ${r.expectedTeamCount}` : ''} 队 · ${r.reason}`}
                  </p>
                  {!r.stage1 && r.clubLabels.length > 0 && <p className="mt-1 text-xs text-muted">已录入：{r.clubLabels.join('、')}</p>}
                  {r.confirmedClubs.length > 0 && (
                    <details className="mt-2">
                      <summary className="text-sm text-good">查看已确认资格 {r.confirmedClubs.length}{r.expectedTeamCount ? ` / ${r.expectedTeamCount}` : ''} 家</summary>
                      <ul className="mt-2 space-y-1.5 text-xs text-copy">
                        {r.confirmedClubs.map((club)=> <li key={club.id}>
                          <strong>{club.name}</strong> · {club.qualification === 'partner' ? '合作/直邀' : '已确认资格'}
                          {club.sourceUrl?.startsWith('https://') && <a href={club.sourceUrl} target="_blank" rel="noopener noreferrer" className="ml-1 text-good underline">资格来源</a>}
                          {club.announcedRoster?.length && <div className="mt-0.5 text-muted">
                            官宣名单（非首场锁定）：{club.announcedRoster.map((p)=>p.handle).join(' / ')}
                            {club.rosterSourceUrls?.[0]?.startsWith('https://') && <a href={club.rosterSourceUrls[0]} target="_blank" rel="noopener noreferrer" className="ml-1 text-good underline">查看公告</a>}
                            {club.announcedRoster.some((p)=>p.preseasonProjection) && <p>2026 数据的赛前参考（非 2027 实绩）：{club.announcedRoster.flatMap((p)=>p.preseasonProjection?.basedOnSeason===2026 ? [`${p.handle} ${p.preseasonProjection.estimateOVR}`] : []).join(' / ')}</p>}
                          </div>}
                        </li>)}
                      </ul>
                    </details>
                  )}
                  {r.label && <p className="mt-1 text-xs text-muted">{r.label}</p>}
                </li>
              ))}
            </ul>
          </> : <p className="text-sm text-copy">经典数据库保留原版内容和存档，原模拟年份不等于独立认证的历史年份。</p>}
        </section>
        </details>

        {!previewOnly && <div className="recruit-desk">
          <aside className="coach-selection" tabIndex={-1} aria-label="已选执教俱乐部" ref={launch}>
            <div className="selection-heading">
              <h2>已选执教俱乐部</h2><span>{year} / {historical ? '历史赛季' : '经典数据库'}</span>
            </div>

            {selectedTeam
              ? <SelectionSheet team={selectedTeam} average={masteryByTeam.get(selectedTeam.id)} historical={historical} onInspect={() => onInspectTeam(selectedTeam)}
                  onStart={() => startNewCareer(selectedTeam.id)} />
              : <p className="p-5 text-sm text-muted">请先选择一支战队。</p>}
            <AiTransferActivity/>
            <GrassrootsEntry />
          </aside>
          <section className="club-browser" ref={listing} tabIndex={-1} aria-labelledby="team-select-title">
            <div className="club-browser-head">
              <div className="flex items-center gap-3">
                <h2 id="team-select-title">选择战队</h2>
                <span role="status" className="text-caption text-muted">{filteredTeams.length > pageSize && !showAll ? `${first + 1}–${first + visibleTeams.length} / ` : ''}{filteredTeams.length} 队</span>
              </div>
              <div className="team-search">
                <Search size={17} aria-hidden="true"/>
                <input type="text" value={searchQuery} aria-label="搜索战队或选手"
                  onChange={e => { setOffset(0); setSearchQuery(e.target.value); }}
                  placeholder="搜索战队名称、简称或选手 ID"/>
                {searchQuery && <button type="button" aria-label="清空搜索" onClick={() => { setOffset(0); setSearchQuery(''); }}><X size={16}/></button>}
              </div>
            </div>
            <div className="recruit-tools">
              <div className="region-rail" role="group" aria-label="赛区筛选">
                <button type="button" aria-pressed={regionFilter === 'ALL'} onClick={() => { setOffset(0); setRegionFilter('ALL'); }}>全部赛区</button>
                {REGIONS.map(region => (
                  <button type="button" key={region.id} aria-pressed={regionFilter === region.id}
                    onClick={() => { setOffset(0); setRegionFilter(region.id); }} title={region.nameZh}
                    aria-label={`${region.nameZh} (${eraTeams.filter(t => t.region === region.id).length})`}>
                    {region.shortName}
                  </button>
                ))}
              </div>
              <div className="filter-selects">
                <select value={groupFilter} aria-label="分组筛选" onChange={e => { setOffset(0); setGroupFilter(e.target.value as SeasonGroup | 'ALL'); }}>
                  <option value="ALL">全部分组</option>
                  <option value="Alpha">Alpha</option><option value="Omega">Omega</option>
                </select>
                <label>
                  <ArrowDownUp size={14} aria-hidden="true" />
                  <select value={sortMode} aria-label="战队排序方式" onChange={e => { setOffset(0); setSortMode(e.target.value as TeamSortMode); }}>
                    <option value="OVR_DESC">战力 OVR 从高到低</option>
                    <option value="OVR_ASC">战力 OVR 从低到高</option>
                    <option value="MASTERY_DESC">图池均熟从高到低</option>
                    <option value="DEFAULT">默认赛区顺序</option>
                  </select>
                </label>
              </div>
            </div>
            {!filteredTeams.length ? (
              <div className="circuit-panel wrap-anywhere p-8 text-center text-sm text-copy">
                未找到匹配「{searchQuery}」的战队或选手
                <button type="button" className="circuit-link mx-auto mt-3 block" onClick={resetFilters}>重置筛选条件</button>
              </div>
            ) : <div className="club-grid">
              {visibleTeams.map(team => {
                const isSelected = team.id === selectedTeam?.id;
                return (
                  <article className="team-card" key={team.id} style={clubColor(team)}
                    data-team-id={team.id} data-selected={isSelected}>
                    <button type="button" aria-label={`选中 ${team.name}`} className="club-pick"
                      onClick={() => choose(team)} aria-pressed={isSelected}>
                      <ClubMark team={team}/>
                      <span className="min-w-0">
                        <span className="card-region">{REGIONS_BY_ID[team.region].shortName} · {team.registration2027?({partner:'长期合作',temporary:'临时合作',national:'全国大赛突围'})[team.registration2027]:team.group}</span>
                        <span className="club-name">{team.name}</span>
                      </span>
                      <span className="ovr-stat"><strong>{getTeamAverageRating(team)}</strong><span>OVR</span></span>
                      <span className="club-lineup">
                        {team.roster.map(player => <span key={player.id} title={`${roles[player.role]} · ${player.rating}${player.isIgl ? ' · 指挥' : ''}`}
                          className={player.isIgl ? 'text-warn' : undefined}>{player.handle}</span>)}
                        {team.reserves?.map(p => <span className="text-muted" key={p.id}>替补 · {p.handle}</span>)}
                      </span>
                    </button>
                    <div className="club-actions">
                      <button type="button" onClick={() => onInspectTeam(team)}>阵容详情</button>
                      {isSelected
                        ? <span><Check size={14}/>已选</span>
                        : <button type="button" onClick={() => setCompare(team)} aria-label={`对比 ${selectedTeam?.shortName} 和 ${team.shortName}`}>
                            <Columns2 size={14}/>对比
                          </button>}
                      <button type="button" onClick={() => startNewCareer(team.id)}>
                        <Play size={12} fill="currentColor"/>选队开档
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>}
            {filteredTeams.length > pageSize && <nav className="club-pagination" aria-label="战队翻页">
              {!showAll && <>
                <button type="button" disabled={page === 0} onClick={() => openPage(first - pageSize)}>上一页</button>
                <span>第 {page + 1} / {Math.ceil(filteredTeams.length / pageSize)} 页</span>
                <button type="button" disabled={first + pageSize >= filteredTeams.length} onClick={() => openPage(first + pageSize)}>下一页</button>
              </>}
              <button type="button" onClick={() => openPage(0, !showAll)}>{showAll ? '恢复分页' : '显示全部'}</button>
            </nav>}
          </section>
        </div>}
        <CommunityGroup/>
        {selectedTeam && compare && <ClubComparison team={selectedTeam} challenger={compare}
          onChoose={choose} onClose={() => setCompare(null)}/>}
      </div>
    </main>
  );
}
