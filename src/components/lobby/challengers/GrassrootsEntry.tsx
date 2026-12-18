import { useMemo, useState, type CSSProperties, type FormEvent } from 'react';
import { ArrowRight, Flag, Mountain, X } from 'lucide-react';
import { REGION_IDS, REGIONS_BY_ID } from '../../../data/regions';
import { useCareerStore } from '../../../store';
import { buildGrassrootsSquad, grassrootsNameError, GRASSROOTS_OPENING_FUNDS, type GrassrootsStartInput } from '../../../store/grassroots';
import type { PlayerRole } from '../../../types';
import { ClubMark } from '../ClubMark';
import { useCoachDialog } from '../useCoachDialog';
import './challengers.css';

export const TIER2_ROLES: Record<PlayerRole, string> = {
  Duelist:'决斗', Initiator:'先锋', Controller:'控场', Sentinel:'哨位', Flex:'自由人',
};
export const STARTUP_RULES = '游戏采用历史灵感的两年临时席位；不等同于 Riot 现行赛制。';
export function ChallengersRules() {
  return <details className="tier2-rules">
    <summary>赛制说明</summary>
    <p>单循环 BO3 前四晋级季后赛，新赛季季后赛和晋升赛均为四队双败。败者组决赛、总决赛为 BO5，总决赛不重置。已在旧版排定的淘汰赛沿用原签表。</p>
    <p>各赛区按季后赛排名产生四个晋升赛种子，晋升赛冠军获 VCT 两年临时席位。二队能争次级冠军但不参与晋升，名额由常规赛排名靠前的合资格队伍递补。</p>
    <p>这是历史灵感的游戏规则。现实 VCT 2026 改为挑战者直争第二赛段季后赛资格，2027 主要通过开放预选和杯赛晋级。</p>
    <a href="https://valorantesports.com/en-US/news/vct-2026-season-start-eyntk" target="_blank" rel="noreferrer">Riot · 2026 规则</a>{' '}
    <a href="https://valorantesports.com/en-US/news/the-full-2027-vct-season-format" target="_blank" rel="noreferrer">Riot · 2027 规则</a>
  </details>;
}

const DEFAULTS: GrassrootsStartInput = {
  region: 'CN', name: '', shortName: '', primaryColor: '#39cbb5', secondaryColor: '#a5e5fa',
};

function GrassrootsForm({ close }: { close: () => void }) {
  const ref = useCoachDialog();
  const start = useCareerStore(s => s.startGrassrootsCareer);
  const [draft, setDraft] = useState(DEFAULTS);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const preview = useMemo(() => buildGrassrootsSquad({ ...draft,
    name: draft.name.trim() || '极光竞技', shortName: draft.shortName.trim() || 'AUR',
  }), [draft]);
  function change<K extends keyof GrassrootsStartInput>(key: K, value: GrassrootsStartInput[K]) {
    setDraft(prev => ({ ...prev, [key]: value }));
    setNotice('');
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const invalid = grassrootsNameError(draft);
    if (invalid) { setNotice(invalid); return; }
    if (!preview) return;
    setBusy(true);
    setNotice('');
    try {
      const result = await start(draft, preview);
      if (result.ok) close();
      else setNotice(result.message);
    } catch {
      setNotice('未能创建草根存档，请稍后重试。');
    } finally { setBusy(false); }
  }
  return <dialog ref={ref} className="tier2-dialog" aria-labelledby="grassroots-title"
    onCancel={event => { event.preventDefault(); if (!busy) close(); }}>
    <header className="tier2-hero">
      <div><p className="tier2-kicker"><Flag size={15} aria-hidden="true" /> 2026 模拟赛季 · 新建草根生涯</p>
        <h2 id="grassroots-title" className="vct-display">创建草根战队</h2>
        <p>签下首发五人，从本赛区的 Challengers 打起。</p>
      </div>
      <button type="button" className="circuit-link tier2-dismiss" aria-label="关闭草根建队"
        disabled={busy} onClick={close}><X size={21} aria-hidden="true" /></button>
    </header>
    <form className="tier2-create" onSubmit={e => void submit(e)}>
      <div className="tier2-crest" style={{ '--tier2-accent': draft.primaryColor, '--tier2-glow': draft.secondaryColor } as CSSProperties}>
        <ClubMark team={{name:draft.name || '草根战队', shortName:draft.shortName.trim() || 'T2', primaryColor:draft.primaryColor}} size="md" />
        <div><strong>{draft.name.trim() || '你的草根战队'}</strong><small>{REGIONS_BY_ID[draft.region].nameZh} · Challengers</small></div>
        <div><small>启动预算</small><b>{GRASSROOTS_OPENING_FUNDS.toLocaleString('zh-CN')}</b></div>
      </div>
      <div className="tier2-fields">
        <label>队名<input type="text" maxLength={48} required placeholder="如：极光竞技"
          value={draft.name} data-dialog-start onChange={e => change('name', e.target.value)} /></label>
        <label>战队简称<input type="text" maxLength={16} required placeholder="如：AUR"
          autoCapitalize="characters" value={draft.shortName} onChange={e => change('shortName', e.target.value)} /></label>
        <label>加入赛区<select value={draft.region} onChange={e => change('region', e.target.value as GrassrootsStartInput['region'])}>
          {REGION_IDS.map(id => <option key={id} value={id}>{REGIONS_BY_ID[id].nameZh}</option>)}
        </select></label>
        <fieldset className="tier2-colors"><legend>俱乐部配色</legend>
          <label>主色<input type="color" value={draft.primaryColor} onChange={e => change('primaryColor', e.target.value)} /></label>
          <label>辅色<input type="color" value={draft.secondaryColor} onChange={e => change('secondaryColor', e.target.value)} /></label>
        </fieldset>
      </div>
      <p className="tier2-help">队名最多 24 字，简称 2–8 字。开档使用固定预算；低薪自由人和青训新星都先打本区次级。</p>
      {preview && <section className="tier2-launch-roster" aria-label="草根首发五人预览">
        <h3>首发预览 <small>3 自由人 · 2 青训</small></h3>
        <ul>{preview.team.roster.map((p,i)=><li key={p.id}><strong>{p.handle}</strong><small>{TIER2_ROLES[p.role]} · {preview.origins[i]}</small>
          <b title="总评">{p.rating}</b></li>)}</ul>
      </section>}
      {notice && <p className="tier2-feedback" role="alert">{notice}</p>}
      <div className="tier2-actions">
        <button type="button" className="circuit-link" onClick={close} disabled={busy}>取消</button>
        <button type="submit" className="circuit-cta" disabled={busy}>
          {busy ? '正在创建…' : '建队并进入次级联赛'} <ArrowRight size={16} aria-hidden="true" />
        </button>
      </div>
      <ChallengersRules />
    </form>
  </dialog>;
}

export function GrassrootsEntry() {
  const [open, setOpen] = useState(false);
  return <section className="circuit-panel tier2-entry" aria-labelledby="grassroots-entry-title">
    <Mountain size={23} className="tier2-entry-mark" aria-hidden="true" />
    <div className="min-w-0">
      <p className="tier2-kicker">挑战生涯 · CHALLENGERS</p>
      <h2 id="grassroots-entry-title">从次级联赛打进 VCT</h2>
      <p>组建自己的五人队，争夺晋升赛席位。不影响现有生涯。</p>
    </div>
    <button type="button" className="circuit-link tier2-open" onClick={() => setOpen(true)}>
      自建草根战队 <ArrowRight size={16} aria-hidden="true" />
    </button>
    {open && <GrassrootsForm close={() => setOpen(false)} />}
  </section>;
}
