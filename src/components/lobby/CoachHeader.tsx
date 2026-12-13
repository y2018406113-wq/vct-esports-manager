import { ArrowLeft, CalendarDays, CheckCheck, Eye, Save } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { REGIONS_BY_ID, getTeamAverageRating } from '../../data';
import { useCareerStore } from '../../store';
import type { Team } from '../../types';
import { ClubMark } from './ClubMark';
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
  const year = useCareerStore(s => s.seasonYear);
  const historical = useCareerStore(s => s.historical);
  const balance = useCareerStore(s => s.clubFinance.balance);
  const save = useCareerStore(s => s.saveCurrentCareer);
  const lobby = useCareerStore(s => s.returnToLobby);
  const savedAt = useCareerStore(s => s.lastSavedAt);
  const backend = useCareerStore(s => s.storageBackend);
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
          <strong>{points.totalPoints}<small>赛区 #{points.rank}</small></strong>
        </button>}
        <div><span>俱乐部资金</span><strong>${balance.toLocaleString('zh-CN')}</strong></div>
      </div>
      <div className="coach-operations">
        <div className="coach-actions">
          {onSchedule && <button type="button" className="circuit-link" onClick={onSchedule}>
            <CalendarDays size={16} aria-hidden="true"/>查看当前赛程
          </button>}
          <button type="button" className="circuit-link" onClick={() => onInspect(team)}>
            <Eye size={16} aria-hidden="true"/>我队阵容
          </button>
          <button type="button" className="circuit-link" onClick={handleSave} disabled={saving}>
            <Save size={16} aria-hidden="true"/>保存存档
          </button>
          <button type="button" className="circuit-link" onClick={lobby}>
            <ArrowLeft size={16} aria-hidden="true"/>选队大厅
          </button>
        </div>
        <span role="status" className="coach-save" data-alert={backend === 'memory' || feedback.includes('失败')}>
          {(notice || feedback) && <>{stamp && backend !== 'memory' && !feedback && <CheckCheck size={14} aria-hidden="true"/>}{feedback || notice}</>}
        </span>
      </div>
    </header>
  );
}
