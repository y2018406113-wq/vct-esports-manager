import { loadPanel, ViewBoundary } from './components/loadPanel';
import type { SecretaryTarget } from './components/lobby/HeadCoachOffice';
import { nextAdvisorMatch, type AdvisorTopic, type Signing } from './store/smartAdvisor';
import { WorkshopButton } from './components/lobby/WorkshopButton';
import { isArchivedSeasonYear, type CoachingEdition } from './data/eras/historicalSeasons';
import { isCircuit2024 } from './store/format2024';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { MarketEntry, OpenMarket } from './components/lobby/manager/MarketEntry';
import { canLeaveDraft } from './components/bp/canLeaveDraft';
import { BarChart3, GraduationCap, Map, Radio, Trophy } from 'lucide-react';
import { MatchErrorBoundary } from './components/broadcast/MatchErrorBoundary';
import { TeamSelectLobby } from './components/lobby/TeamSelectLobby';
import { FirstVisitFanNotice, FooterFanDisclaimer } from './components/lobby/FanWorkDisclaimer';
import { UpdateChangelog } from './components/lobby/UpdateChangelog';
import { DisplayDensity } from './components/lobby/DisplayDensity';
import { MatchReportProvider, type ReviewScrim } from './components/reports/ReportProvider';
import { getActiveStageMatches, liveMatchScope, useCareerStore, useMatchStore } from './store';
import { isSimulatedDynasty } from './store/futureDynasty';
import type { HeatmapKillPoint, MapScoreRecord, ScheduleMatch, Team } from './types';
import { lineupNotice } from './store/transferWindow';
import type { SeasonStatsProps, StatsFilters } from './components/reports/SeasonStats';

const SeasonSponsor = loadPanel(() => import('./components/lobby/SeasonSponsor').then(m=>m.SeasonSponsor));
const FinanceDialog = loadPanel(() => import('./components/lobby/ClubFinance').then(m=>m.FinanceDialog));
const FinanceNotice = lazy(() => import('./components/lobby/ClubFinance').then(m=>({default:m.FinanceNotice})));
const HeadCoachOffice = loadPanel(() => import('./components/lobby/HeadCoachOffice').then(m=>m.HeadCoachOffice));
const PendingDot = lazy(() => import('./components/lobby/HeadCoachOffice').then(m=>({default:m.PendingDot})));
const CareerGuide = lazy(() => import('./components/lobby/HeadCoachOffice').then(m=>({default:m.CareerGuide})));
const ClubSecretary = lazy(() => import('./components/lobby/HeadCoachOffice').then(m=>({default:m.ClubSecretary})));
const LiveMatchView = loadPanel(() => import('./components/broadcast/LiveMatchView').then(m => m.LiveMatchView));
const MapLabView = loadPanel<{openPractice?:boolean;reviewScrim?:ReviewScrim}>(() => import('./components/canvas/MapLabView').then(m => m.MapLabView));
const SeasonStats = loadPanel<SeasonStatsProps>(() => import('./components/reports/SeasonStats').then(m => m.SeasonStats));
const TransferHub = lazy(() => import('./components/lobby/manager/TransferHub'));
const SeasonHub = loadPanel(() => import('./components/lobby/SeasonHub').then(m => m.SeasonHub));
const TeamRosterModal = lazy(() => import('./components/lobby/TeamRosterModal').then(m => ({default:m.TeamRosterModal})));
const HistoricalSeasonHub = loadPanel(() => import('./components/lobby/HistoricalSeasonHub').then(m => m.HistoricalSeasonHub));
const SeasonGrowthPanel = loadPanel(() => import('./components/lobby/SeasonGrowthPanel').then(m => m.SeasonGrowthPanel));
const DynastyOffseason = loadPanel(() => import('./components/lobby/DynastyOffseason').then(m => m.DynastyOffseason));
const DynastySeasonEnd = loadPanel(() => import('./components/lobby/DynastyOffseason').then(m => m.DynastySeasonEnd));
const DynastyRoadmap = loadPanel(() => import('./components/lobby/DynastyRoadmap').then(m => m.DynastyRoadmap));
const CareerNews = loadPanel(() => import('./components/lobby/CareerNews').then(m => m.CareerNews));
const ChallengersHub = lazy(() => import('./components/lobby/challengers/ChallengersHub').then(m => ({default:m.ChallengersHub})));
const GrassrootsSeatPanel = lazy(() => import('./components/lobby/challengers/ChallengersHub').then(m => ({default:m.GrassrootsSeatPanel})));
const FinanceCrisisNotice = lazy(() => import('./components/lobby/FinanceCrisisNotice').then(m => ({default:m.FinanceCrisisNotice})));
const ChronicleEntry = loadPanel(() => import('./components/reports/ChronicleEntry').then(m => m.ChronicleEntry));
const CareerAwardsNotice = loadPanel(() => import('./components/reports/PlayerHonors').then(m => m.CareerAwardsNotice));

type AppWorkspaceView = 'CAREER' | 'LIVE_MATCH' | 'MAP_LAB' | 'STATS' | 'MARKET' | 'CHALLENGERS' | 'CHALLENGERS_LIVE' | 'COACH';
type AppWorkspace = { scope: string; view: AppWorkspaceView; match: ScheduleMatch | null; customId?: string; marketFocus?:'free'|'youth'|'sell'; signing?:Signing; contractFocus?:boolean; trainingFocus?:boolean; awardYear?:number; reviewScrim?:ReviewScrim };

export function App() {
  const phase = useCareerStore((s) => s.phase);
  const seasonYear = useCareerStore((s) => s.seasonYear);
  const historical = useCareerStore((s) => s.historical);
  const activeSlotId = useCareerStore((s) => s.activeSlotId);
  const scope = useCareerStore(liveMatchScope);
  const userTeamId = useCareerStore((s) => s.userTeamId);
  const activeLiveMatch = useCareerStore((s) => s.activeLiveMatch);
  const activeChallengersMatch = useCareerStore((s) => s.activeChallengersMatch);
  const grassroots = useCareerStore((s) => s.grassroots);
  const inlineGuide=useCareerStore(s=>s.coachOffice.inlineGuide && s.coachOffice.guide<3);
  const shortLineup=useCareerStore(lineupNotice);
  const [matchNotice,setMatchNotice] = useState('');
  const [secretaryFinance,setSecretaryFinance]=useState<string>();
  const [marketTopic,setMarketTopic]=useState<AdvisorTopic>('market');
  const preparedMatch = useCareerStore(s => s.preparation?.scope === scope && s.activeSlotId
    ? getActiveStageMatches(s).find(m => m.id === s.preparation?.matchId && m.status === 'PENDING')
    : undefined);
  const startNewCareer = useCareerStore((s) => s.startNewCareer);
  const recordManualMatchResult = useCareerStore((s) => s.recordManualMatchResult);
  const hydrateActiveLiveMatch = useCareerStore((s) => s.hydrateActiveLiveMatch);
  const clearActiveLiveMatch = useCareerStore((s) => s.clearActiveLiveMatch);

  const [lobbyEdition, setLobbyEdition] = useState<CoachingEdition>('classic');
  const [noticeReady, setNoticeReady] = useState(false);
  const readyAfterDisclaimer = useCallback(() => setNoticeReady(true), []);
  const [inspectedTeam, setInspectedTeam] = useState<Team | null>(null);
  const statsFilters=useRef<StatsFilters|undefined>(undefined);
  const draftDirty = useRef(false);
  const onDraftChange = useCallback((dirty: boolean) => { draftDirty.current = dirty; }, []);
  const [workspace, setWorkspace] = useState<AppWorkspace>({ scope, view: 'CAREER', match: null });
  const workspaceView = workspace.scope === scope ? workspace.view : 'CAREER';
  const watchedMatch = workspace.scope === scope ? workspace.match : null;
  const activeMatchId = activeLiveMatch?.isCareerMatch ? activeLiveMatch.matchId : null;
  const lowerDesk = workspaceView === 'CHALLENGERS' || workspaceView === 'CHALLENGERS_LIVE' ||
    (workspaceView === 'CAREER' && phase === 'CHALLENGERS');
  const showWorkspace = (view: AppWorkspaceView, match: ScheduleMatch | null = null) => setWorkspace({ scope, view, match });

  useEffect(() => {
    hydrateActiveLiveMatch();
  }, [hydrateActiveLiveMatch]);
  useEffect(() => {
    if (workspace.scope !== scope) setWorkspace({ scope, view: 'CAREER', match: null });
    if (workspaceView !== 'LIVE_MATCH' && workspaceView !== 'CHALLENGERS_LIVE') useMatchStore.getState().resetMatchSession();
  }, [scope, workspace.scope, workspaceView]);

  const [more,setMore]=useState(false);
  const [guideFinish,setGuideFinish]=useState('');
  useEffect(()=>{
    if(!guideFinish || guideFinish!==scope || workspaceView!=='CAREER')return;
    const locate=()=>{
      const target=document.querySelector<HTMLElement>('.kickoff-desk, [data-testid^="watch-match-btn-"], .tier2-hub');
      if(!target)return false;
      target.tabIndex=-1;
      target.scrollIntoView({block:'center'});
      target.focus({preventScroll:true});
      target.classList.add('first-fixture');
      setGuideFinish('');
      return true;
    };
    if(locate())return;
    const observer=new MutationObserver(()=>{if(locate())observer.disconnect();});
    observer.observe(document.body,{childList:true,subtree:true});
    const stop=setTimeout(()=>observer.disconnect(),4000);
    return ()=>{clearTimeout(stop);observer.disconnect();};
  },[guideFinish,scope,workspaceView]);

  const handleWatchMatch = (match: ScheduleMatch | null) => {
    // A schedule row can be stale after restoring a slot. The persisted
    // broadcast or review takes precedence over opening a second fixture.
    let checkpoint: ReturnType<typeof hydrateActiveLiveMatch>;
    try {checkpoint=hydrateActiveLiveMatch();}
    catch {setMatchNotice('未能读取比赛检查点；现有存档仍保留，请从大厅重试。');return;}
    if(!checkpoint?.isCareerMatch && match){
      try {
        const result=useCareerStore.getState().prepareLeagueMatch(match.id);
        if(!result.ok){setMatchNotice(result.message);return;}
      } catch {setMatchNotice('无法读取比赛名单，请返回阵容检查首发后再试。现有存档未清除。');return;}
    }
    setMatchNotice('');
    showWorkspace('LIVE_MATCH', checkpoint?.isCareerMatch ? null : match);
  };

  const handleResumeLiveMatch = () => { if (canLeaveDraft(draftDirty.current)) handleWatchMatch(null); };

  const handleLiveTab = () => {
    if (workspaceView === 'LIVE_MATCH' || !canLeaveDraft(draftDirty.current)) return;
    handleWatchMatch(preparedMatch ?? (historical ? useCareerStore.getState().getNextUserMatch() : null));
  };

  const handleExitToCareer = () => {
    setMatchNotice('');
    showWorkspace('CAREER');
  };

  const openMarket = () => {
    if (workspaceView === 'MARKET' || !canLeaveDraft(draftDirty.current)) return;
    showWorkspace('MARKET');
    window.scrollTo(0, 0);
  };

  const handleFinishCareerMatch = (
    matchId: string,
    mapResults: MapScoreRecord[],
    heatmapPoints: HeatmapKillPoint[],
    source?: 'simulated',
  ) => {
    if (liveMatchScope(useCareerStore.getState()) !== scope) return false;
    if (!recordManualMatchResult(matchId, mapResults, heatmapPoints, source)) return false;
    clearActiveLiveMatch(matchId, scope);
    handleExitToCareer();
    return true;
  };

  const openChallengers = () => {
    if (!canLeaveDraft(draftDirty.current)) return;
    setMatchNotice('');
    showWorkspace('CHALLENGERS');
    window.scrollTo(0,0);
  };
  const navigateSecretary = (to:SecretaryTarget, signing?:Signing) => {
    if(!canLeaveDraft(draftDirty.current))return false;
    const s=useCareerStore.getState();
    if(!s.userTeamId||!s.activeSlotId)return false;
    if(to==='schedule'){showWorkspace('CAREER');setGuideFinish(scope);}
    else if(to==='lineup')setInspectedTeam(s.teams[s.userTeamId]??null);
    else if(to==='finance')setSecretaryFinance(scope);
    else if(to==='sponsor'){
      showWorkspace('CAREER');
      requestAnimationFrame(()=>requestAnimationFrame(()=>{
        const sponsor=document.querySelector<HTMLElement>('[aria-label="赛季赞助"]');
        if(sponsor){sponsor.scrollIntoView({block:'center'});sponsor.querySelector('button')?.focus({preventScroll:true});}
        else setSecretaryFinance(scope);
      }));
    }else if(to==='academy'){
      setWorkspace({scope,view:'MARKET',match:null,marketFocus:'youth'});window.scrollTo(0,0);
    }else if(to==='market'){
      if(signing){setWorkspace({scope,view:'MARKET',match:null,signing});window.scrollTo(0,0);}
      else openMarket();
    }else if(to==='review'){showWorkspace('STATS');window.scrollTo(0,0);}
    else if(to==='match'){
      const match=nextAdvisorMatch(s);
      if(!match || s.activeLiveMatch || s.activeChallengersMatch)return false;
      if(match.challengers){
        const result=s.prepareChallengersMatch(match.id);
        if(!result.ok){setMatchNotice(result.message);return false;}
        showWorkspace('CHALLENGERS_LIVE');
      }else if(match.fixture){
        handleWatchMatch(match.fixture);
        if(!useCareerStore.getState().preparation)return false;
      }else return false;
      window.scrollTo(0,0);
    }
    else{
      setWorkspace({scope,view:'COACH',match:null,contractFocus:to==='contracts'});
      if(to==='contracts')requestAnimationFrame(()=>requestAnimationFrame(()=>document.getElementById('coach-contract-desk')?.scrollIntoView({block:'start'})));
      else window.scrollTo(0,0);
    }
    return true;
  };
  const handleWatchChallengers = (fixtureId: string) => {
    if (!canLeaveDraft(draftDirty.current)) return;
    let result: ReturnType<ReturnType<typeof useCareerStore.getState>['prepareChallengersMatch']>;
    try {result=useCareerStore.getState().prepareChallengersMatch(fixtureId);}
    catch {setMatchNotice('次级比赛暂不可用，请返回检查名单。现有存档仍保留。');return;}
    if (!result.ok) { setMatchNotice(result.message); return; }
    setMatchNotice('');
    showWorkspace('CHALLENGERS_LIVE');
    window.scrollTo(0,0);
  };
  const finishChallengers = (fixtureId: string, scores: MapScoreRecord[]) => {
    const pending = activeChallengersMatch, state = useCareerStore.getState();
    if (!pending || fixtureId !== pending.fixture.id || liveMatchScope(state) !== scope ||
        !state.confirmChallengersResult(pending.scope,scores)) return false;
    openChallengers();
    return true;
  };

  return (
    <MatchReportProvider scope={scope} onReviewGo={(to,reviewScrim)=>{
      if(!canLeaveDraft(draftDirty.current))return false;
      setWorkspace({scope,view:'MAP_LAB',match:null,trainingFocus:to==='training',reviewScrim});
      window.scrollTo(0,0);
      return true;
    }}>
    <OpenMarket.Provider value={openMarket}>
    <div className="min-h-screen bg-void text-ink">
      {/* Global Broadcast Top Switcher */}
      <nav aria-label="主导航" className="circuit-nav">
        <div className="circuit-nav-inner">
          <div className="coach-brand">
            <svg width="35" height="32" viewBox="0 0 40 36" aria-hidden="true">
              <path fill="currentColor" d="M0 5h17l-4 6H9l6 13 4 7H12L0 8zm27 0h13l-1 4-12 22h-7l3-6 8-14h-8z" />
              <path fill="var(--color-ink)" d="M20 5h5l-7 11h7l-6 11-4-7-3-6z" />
            </svg>
            <span className="circuit-wordmark">电竞经理</span>
          </div>

          <div className="circuit-links" data-more={more} onKeyDown={e=>{if(e.key==='Escape')setMore(false)}}
            onClick={e=>{if((e.target as Element).closest('button:not(.nav-more),a'))setMore(false)}}>
            <button type="button" className="nav-more" aria-expanded={more} onClick={()=>setMore(v=>!v)}>更多
              {activeSlotId && <Suspense fallback={null}><PendingDot/></Suspense>}
            </button>
            <button
              type="button"
              onClick={() => { if (canLeaveDraft(draftDirty.current)) handleExitToCareer(); }}
              aria-current={workspaceView === 'CAREER' && !lowerDesk ? 'page' : undefined}
              className="circuit-link nav-career"
            >
              <Trophy className="h-4 w-4" />
              <span>生涯大厅</span><small>生涯</small>
            </button>
            {workspaceView === 'CAREER' && <a href="?legends" className="circuit-link" style={{color:'#edc679'}}
              onClick={event=>{if(!canLeaveDraft(draftDirty.current))event.preventDefault()}}>传奇典藏</a>}
            <MarketEntry current={workspaceView === 'MARKET'} />
            {activeSlotId&&<button type="button" className="circuit-link" data-testid="nav-coach-office"
              aria-current={workspaceView==='COACH'?'page':undefined} onClick={()=>navigateSecretary('coach')}>教练组</button>}
            {activeSlotId && <button type="button" className="circuit-link" onClick={openChallengers}
              data-testid="nav-challengers-tab" aria-current={lowerDesk ? 'page' : undefined}>
              <GraduationCap className="h-4 w-4" aria-hidden="true"/><span>次级联赛</span>
            </button>}

            {activeLiveMatch && workspaceView !== 'LIVE_MATCH' ? (
              <button
                type="button"
                onClick={handleResumeLiveMatch}
                data-testid="nav-resume-watch-btn"
                data-live="true"
                className="circuit-link"
              >
                <Radio className="h-3.5 w-3.5" /><small>比赛</small>
                <span className="coach-resume-label">
                  {activeLiveMatch.awaitingConfirmation ? '确认复盘' : activeLiveMatch.isCareerMatch ? '返回观赛' : '返回焦点战'} <span className="coach-resume-teams">({activeLiveMatch.teamA.shortName} vs {activeLiveMatch.teamB.shortName}{!activeLiveMatch.awaitingConfirmation && ` · R${activeLiveMatch.roundNumber}`})</span>
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleLiveTab}
                data-testid="nav-live-match-tab"
                aria-current={workspaceView === 'LIVE_MATCH' ? 'page' : undefined}
                className="circuit-link"
              >
                <Radio className="h-3.5 w-3.5" /><small>比赛</small>
                <span>{preparedMatch && workspaceView !== 'LIVE_MATCH' ? '继续备战' : '实况直播间'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => { if (canLeaveDraft(draftDirty.current)) showWorkspace('MAP_LAB'); }}
              aria-current={workspaceView === 'MAP_LAB' ? 'page' : undefined}
              className="circuit-link"
            >
              <Map className="h-3.5 w-3.5" />
              <span>战术地图</span>
            </button>
            {activeSlotId && <button type="button" className="circuit-link"
              onClick={() => { if (canLeaveDraft(draftDirty.current)) showWorkspace('STATS'); }}
              aria-current={workspaceView === 'STATS' ? 'page' : undefined}>
              <BarChart3 className="h-4 w-4" aria-hidden="true" /><span>赛季数据</span>
            </button>}
            {workspaceView === 'CAREER' && <WorkshopButton edition={activeSlotId ? historical && isArchivedSeasonYear(historical.year) ? historical.year : 'classic' : lobbyEdition} />}
            <DisplayDensity />
            <UpdateChangelog ready={noticeReady} summary={!activeSlotId&&workspaceView==='CAREER'}/>
          </div>
          {activeSlotId&&workspaceView!=='LIVE_MATCH'&&workspaceView!=='CHALLENGERS_LIVE'&&workspaceView!=='MAP_LAB'&&
            <Suspense fallback={null}><ClubSecretary key={'secretary:'+scope} onGo={navigateSecretary} context={workspaceView==='MARKET'?marketTopic:workspaceView==='STATS'?'review':workspaceView==='COACH'?(workspace.contractFocus?'contracts':'coach'):lowerDesk&&grassroots?.tier!=='challengers'?'academy':'squad'}/></Suspense>}
        </div>
      </nav>
      <div id="release-anchor"/>
      {activeSlotId&&inlineGuide&&workspaceView==='CAREER'&&<Suspense fallback={null}><CareerGuide onGo={navigateSecretary}/></Suspense>}
      {activeSlotId && <Suspense fallback={null}><FinanceNotice onOpen={()=>setSecretaryFinance(scope)}/></Suspense>}
      {activeSlotId && <Suspense fallback={null}><FinanceCrisisNotice key={'crisis:' + scope} active={workspaceView==='CAREER' || workspaceView==='MARKET'}
        onMarket={()=>setWorkspace({scope,view:'MARKET',match:null,marketFocus:'free'})}
        onAcademy={()=>setWorkspace({scope,view:'MARKET',match:null,marketFocus:'youth'})}
        onSell={()=>setWorkspace({scope,view:'MARKET',match:null,marketFocus:'sell'})}/></Suspense>}

      {activeSlotId && workspaceView!=='MARKET' && ((!lowerDesk && shortLineup)||matchNotice) && <aside className="circuit-panel mx-auto my-3 max-w-7xl space-y-2 p-4"
        role="status" aria-label="开赛阵容检查">
        <p className="text-warn">{(!lowerDesk && shortLineup)||matchNotice}</p>
        {!lowerDesk&&shortLineup&&<div className="flex flex-wrap gap-2">
          <button className="circuit-cta min-h-11 px-3" onClick={()=>setWorkspace({scope,view:'MARKET',match:null,marketFocus:'free'})}>去自由市场补人</button>
          <button className="circuit-link min-h-11 px-3" onClick={()=>setWorkspace({scope,view:'MARKET',match:null,marketFocus:'youth'})}>去青训营补位</button>
        </div>}
      </aside>}
      <ViewBoundary key={scope+workspaceView} exit={()=>{setInspectedTeam(null);handleExitToCareer();if(workspaceView==='CAREER')useCareerStore.getState().returnToLobby();}}>
      {/* A grassroots career renders both the review and the league hub. Their sibling keys must never collide. */}
      {activeSlotId && (workspaceView === 'CAREER' || (workspaceView === 'CHALLENGERS' && phase === 'CHALLENGERS')) &&
        <SeasonGrowthPanel key={'growth:' + scope} />}
      {workspaceView === 'CAREER' && activeSlotId && <><SeasonSponsor key={'sponsor:' + scope} /><CareerNews key={'news:' + scope} /><DynastyRoadmap /></>}
      {workspaceView === 'CAREER' && activeSlotId && <ChronicleEntry/>}
      {workspaceView === 'CAREER' && activeSlotId && <CareerAwardsNotice onOpen={awardYear=>setWorkspace({scope,view:'STATS',match:null,awardYear})}/>}
      {workspaceView === 'CAREER' && activeSlotId && grassroots?.tier === 'vct' && <GrassrootsSeatPanel/>}
      {workspaceView==='COACH' ? <HeadCoachOffice key={'coach:'+scope} contractFocus={workspace.contractFocus}/> : workspaceView === 'MARKET' ? (
        <Suspense fallback={<p className="p-6" role="status">正在打开转会市场…</p>}>
          <TransferHub key={scope+':'+(workspace.signing?.player.id??workspace.marketFocus??'home')} onRoster={setInspectedTeam} onAdvisorContext={setMarketTopic} advisorSigning={workspace.signing} onExit={handleExitToCareer} initialCustomId={workspace.customId}
            focus={workspace.marketFocus} onOpenChallengers={openChallengers} />
        </Suspense>
      ) : lowerDesk ? (
        workspaceView === 'CHALLENGERS_LIVE' && activeChallengersMatch
          ? <MatchErrorBoundary key={activeChallengersMatch.scope} mode="次级联赛 / 青训" onExit={()=>{draftDirty.current=false;openChallengers();}}
              onQuick={()=>{
                const {scope,fixture,checkpoint}=activeChallengersMatch;
                if(checkpoint?.awaitingConfirmation)return finishChallengers(fixture.id,checkpoint.mapScoreRecords);
                if(!useCareerStore.getState().simulateChallengersFixture(fixture.id,scope).ok)return false;
                draftDirty.current=false;openChallengers();return true;
              }}>
              <LiveMatchView challengers={activeChallengersMatch} onDraftChange={onDraftChange} onExitToCareer={openChallengers} onFinishCareerMatch={finishChallengers}/>
            </MatchErrorBoundary>
          : <ChallengersHub key={scope} initialView={grassroots?.tier === 'challengers' ? 'grassroots' : grassroots ? 'league' : 'academy'}
              onWatchMatch={handleWatchChallengers}/>
      ) : workspaceView === 'STATS' && activeSlotId ? (
        <SeasonStats key={scope} filters={statsFilters} scope={scope} awardYear={workspace.awardYear} onReturn={handleExitToCareer} />
      ) : workspaceView === 'MAP_LAB' ? (
        <MapLabView openPractice={workspace.trainingFocus} reviewScrim={workspace.reviewScrim} />
      ) : workspaceView === 'LIVE_MATCH' ? (
        historical && !watchedMatch && !activeLiveMatch ? (
          <section className="mx-auto max-w-7xl space-y-3 p-6">
            <p role="status">暂无已排定的我队比赛。可返回生涯大厅推进赛程或观赛其他对局。</p>
            <button type="button" className="circuit-link min-h-11" onClick={handleExitToCareer}>
              返回生涯大厅
            </button>
          </section>
        ) : (
          <MatchErrorBoundary key={scope+':'+(watchedMatch?.id??activeMatchId??'preview')} mode={watchedMatch||activeMatchId?'正式赛':'热身赛'}
            onExit={()=>{draftDirty.current=false;handleExitToCareer();}} onQuick={!watchedMatch&&!activeMatchId?undefined:()=>{
              const s=useCareerStore.getState(),id=watchedMatch?.id??activeMatchId;
              if(!id||liveMatchScope(s)!==scope)return false;
              const live=s.activeLiveMatch;
              if(live?.matchId===id&&live.awaitingConfirmation)return handleFinishCareerMatch(id,live.mapScoreRecords,live.heatmapPoints);
              if(!s.simulateMatch(id,undefined,undefined,scope))return false;
              draftDirty.current=false;handleExitToCareer();return true;
            }}>
          <LiveMatchView
            scheduleMatch={watchedMatch}
            onDraftChange={onDraftChange}
            onFinishCareerMatch={handleFinishCareerMatch}
            onExitToCareer={handleExitToCareer}
          />
          </MatchErrorBoundary>
        )
      ) : phase === 'LOBBY' ? (
        <TeamSelectLobby onEditionChange={setLobbyEdition} onInspectTeam={(team) => setInspectedTeam(team)} />
      ) : historical?.dynasty?.offseason && userTeamId ? (
        <DynastyOffseason onInspect={() => setInspectedTeam(useCareerStore.getState().teams[userTeamId] ?? null)} />
      ) : historical && !isCircuit2024(historical) && !isSimulatedDynasty(historical) ? (
        <>
        <DynastySeasonEnd key={historical.year} />
        <HistoricalSeasonHub
          key={`${activeSlotId}:${seasonYear}`}
          onInspectTeam={(team) => setInspectedTeam(team)}
          onWatchMatch={handleWatchMatch}
          onResume={handleResumeLiveMatch}
          activeMatchId={activeMatchId}
        />
        </>
      ) : (
        <>
        <DynastySeasonEnd />
        <SeasonHub
          key={`${activeSlotId}:${seasonYear}`}
          onInspectTeam={(team) => setInspectedTeam(team)}
          onWatchMatch={handleWatchMatch}
          onResume={handleResumeLiveMatch}
          activeMatchId={activeMatchId}
        />
        </>
      )}

      {(workspaceView === 'CAREER' || workspaceView === 'MARKET' || workspaceView === 'CHALLENGERS') && (
        <footer aria-label="电竞经理">
          <FooterFanDisclaimer />
        </footer>
      )}

      {inspectedTeam && <TeamRosterModal
        team={inspectedTeam}
        onEditCustom={activeSlotId ? customId => {
          setInspectedTeam(null);
          setWorkspace({ scope, view: 'MARKET', match: null, customId });
          window.scrollTo(0, 0);
        } : undefined}
        onClose={() => setInspectedTeam(null)}
        isUserTeam={inspectedTeam !== null && inspectedTeam.id === userTeamId}
        onSelectTeam={
          phase === 'LOBBY'
            ? (teamId) => {
                startNewCareer(teamId);
                setInspectedTeam(null);
                handleExitToCareer();
              }
            : undefined
        }
      />}
      </ViewBoundary>
      {secretaryFinance===scope&&<FinanceDialog close={()=>setSecretaryFinance(undefined)}/>}
      <FirstVisitFanNotice onReady={readyAfterDisclaimer} />
    </div>
    </OpenMarket.Provider>
    </MatchReportProvider>
  );
}

export default App;
