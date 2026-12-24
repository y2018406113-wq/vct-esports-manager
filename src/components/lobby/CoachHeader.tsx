import { ArrowLeft, BookOpen, CalendarDays, CheckCheck, Eye, Radio, Save } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { MAPS_BY_ID, REGIONS_BY_ID, getTeamAverageRating } from '../../data';
import { useCareerStore } from '../../store';
import { expiringPlayers } from '../../store/contractRenewal';
import type { Team } from '../../types';
import { SaveTransferButton } from './SaveTransfer';
import { ClubMark } from './ClubMark';
import { ClubFinanceButton } from './ClubFinance';
import { CAREER_DIFFICULTIES } from '../../data/careerDifficulty';
import { CareerDifficultySetting } from './CareerDifficulty';
import { AiTransferActivity } from './AiTransferActivity';
import { LatestMatchReportButton } from '../reports/MatchReportDialog';
import './coach-season.css';

interface CoachHeaderProps {
  team: Team;
  stageLabel: string;
  points?: { totalPoints: number; rank: number } | null;
  onPoints?: () => void;
  onSchedule?: () => void;
  onInspect: (team: Team) => void;
}

export function CoachHeader({ team, stageLabel, points, onPoints, onSchedule, onInspect }: CoachHeaderProps) {
  const difficulty = useCareerStore(s => s.careerDifficulty);
  const year = useCareerStore(s => s.seasonYear);
  const historical = useCareerStore(s => s.historical);
  const save = useCareerStore(s => s.saveCurrentCareer);
  const lobby = useCareerStore(s => s.returnToLobby);
  const savedAt = useCareerStore(s => s.lastSavedAt);
  const backend = useCareerStore(s => s.storageBackend);
  const expiring = useCareerStore(s => expiringPlayers(s,team).map(p=>p.handle).join('、'));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  async function handleSave() {
    if (timer.current) clearTimeout(timer.current);
    setSaving(true);
    setFeedback('正在保存…');
    try {
      const stored = await save();
      if (stored === 'memory') setFeedback('仅保存在当前页面');
      else if (!stored) setFeedback('保存失败，请重试');
      else {
        setFeedback('已保存存档');
        timer.current = setTimeout(() => setFeedback(''), 2600);
      }
    } catch {
      setFeedback('保存失败，请重试');
    } finally {
      setSaving(false);
    }
  }

  const stamp = savedAt && new Date(savedAt).toLocaleTimeString('zh-CN', {
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const notice = backend === 'memory' ? '仅保存在当前页面' : stamp ? '已保存 · ' + stamp : '';
  return (
    <header className="coach-header" style={{ '--club-color': team.primaryColor } as CSSProperties}>
      <div className="coach-identity">
        <ClubMark team={team}/>
        <div className="min-w-0">
          <div className="coach-competition">
            {year} {historical ? '年度赛季' : '经典赛季'} · {REGIONS_BY_ID[team.region].shortName} · {team.group}
          </div>
          <h1 className="club-title">{team.name}</h1>
          <p>{stageLabel}</p>
        </div>
      </div>
      <div className="coach-numbers">
        <div><span>{historical ? '同年估值' : '首发均分'}</span><strong>{getTeamAverageRating(team)}</strong></div>
        {points && <button type="button" onClick={onPoints}>
          <span>冠军赛积分</span>
          <strong>{points.totalPoints}</strong><small>赛区排名 第 {points.rank} 名</small>
        </button>}
        <ClubFinanceButton/>
      </div>
      <div className="coach-operations">
        <div className="coach-actions">
          {onSchedule && <button type="button" className="circuit-link" onClick={onSchedule}>
            <CalendarDays size={16} aria-hidden="true"/>查看当前赛程
          </button>}
          <button type="button" className="circuit-link" onClick={() => onInspect(team)}>
            <Eye size={16} aria-hidden="true"/>我队阵容
          </button>
          {expiring && <button type="button" className="circuit-link max-w-full wrap-anywhere text-warn" onClick={()=>onInspect(team)}>
            合同到期 · {expiring} · 查看阵容
          </button>}
          <LatestMatchReportButton teamId={team.id} />
          <button type="button" className="circuit-link" onClick={handleSave} disabled={saving}>
            <Save size={16} aria-hidden="true"/>保存存档
          </button>
          <SaveTransferButton mode="export" label="导出存档"/>
          <button type="button" className="circuit-link" onClick={lobby}>
            <ArrowLeft size={16} aria-hidden="true"/>选队大厅
          </button>
        </div>
        <details className="text-xs text-copy">
          <summary className="min-h-8 cursor-pointer content-center">生涯设置 · {CAREER_DIFFICULTIES[difficulty].label}</summary>
          <CareerDifficultySetting/>
          <AiTransferActivity/>
        </details>
        <span role="status" className="coach-save" data-alert={backend === 'memory' || feedback.includes('失败')}>
          {(notice || feedback) && <>{stamp && backend !== 'memory' && !feedback && <CheckCheck size={14} aria-hidden="true"/>}{feedback || notice}</>}
        </span>
      </div>
    </header>
  );
}

/** One path back to the actual checkpoint. Never restart a pending fixture from its schedule row. */
export function CoachCheckpoint({ onResume }: { onResume: () => void }) {
  const live = useCareerStore(s => s.activeLiveMatch);
  if (!live?.isCareerMatch) return null;

  const { bo3, teamA, teamB, awaitingConfirmation: pending } = live;
  const mapId = bo3.mapOrder[bo3.currentMapIndex];
  const map = mapId && MAPS_BY_ID[mapId];
  const series = `${bo3.teamAMapsWon} : ${bo3.teamBMapsWon}`;
  const round = `${live.teamARounds} : ${live.teamBRounds}`;
  return (
    <section className="kickoff-desk" aria-label={pending ? '赛后结果待确认' : '进行中的比赛'} data-testid="career-checkpoint">
      <div className="kickoff-main">
        <div className="min-w-0">
          <div className="kickoff-title">
            <h2 className="font-bold text-good">{pending ? '结果待确认' : '比赛进行中'}</h2>
            <span>{pending ? `BO${live.bestOf} · 系列赛比分` :
              `第 ${bo3.currentMapIndex + 1} 图${map ? ' · ' + map.nameZh : ''} · 第 ${live.roundNumber} 回合`}</span>
          </div>
          <div className="kickoff-duel">
            <span className="kickoff-side"><ClubMark team={teamA}/>{teamA.shortName}</span>
            <strong className="kickoff-side text-good">{pending ? series : round}</strong>
            <span className="kickoff-side">{teamB.shortName}<ClubMark team={teamB}/></span>
            {!pending && <span className="kickoff-series">大比分 {series}</span>}
          </div>
          <p className="kickoff-hint">{pending ? '在复盘中确认结果后，赛程才会更新。' : '比赛进度已保留，完成本场后才能推进赛程。'}</p>
        </div>
        <button type="button" className="circuit-cta kickoff-primary" onClick={onResume}
          data-testid={`resume-match-btn-${live.matchId}`}>
          {pending ? <BookOpen size={17} aria-hidden="true"/> : <Radio size={17} aria-hidden="true"/>}
          {pending ? '查看复盘' : '继续观赛'}
        </button>
      </div>
    </section>
  );
}
