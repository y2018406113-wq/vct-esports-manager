import { GenerationalBadge } from '../AgentTraining';
import { PlayerSeasonAcs } from '../../clubhouse/PlayerSeasonAcs';
import { PlayerMoraleBadge } from '../../clubhouse/MoraleBadges';
import { countryRegionLabel } from '../../../data/residency';
import { useId, type CSSProperties } from 'react';
import { AGENT_CATALOG } from '../../../data/agentCatalog';
import { TRAIT_DEFINITIONS } from '../../../data';
import { getPlayerTraits } from '../../../engine/TraitModifiers';
import { isImport } from '../../../store/playerRegions';
import { playerResidency } from '../../../data/residency';
import type { Team } from '../../../types';
import { ClubMark } from '../ClubMark';
import { playerRoleLabel } from '../TransferMarket';
import { CustomMark } from '../PlayerWorkshop';
import { attributes, type Listing } from './market';
import { MarketAgeBadge } from './MarketAgeBadge';
import { useCareerStore } from '../../../store';

export const clubColor = (team: Team | null) =>
  ({ '--crest': team?.primaryColor || '#52b6b5' }) as CSSProperties;

// Original jersey, using the save's club colours rather than remote player assets.
export function Kit({ club, handle }: { club: Team|null; handle:string }) {
  const id = useId();
  return <svg className="mx-kit" viewBox="0 0 220 190" aria-hidden="true" style={clubColor(club)}>
    <defs>
      <linearGradient id={id + 'cloth'} x2=".8" y2="1">
        <stop stopColor="white" stopOpacity=".35"/><stop offset=".24" stopColor="#041323" stopOpacity=".27"/>
        <stop offset=".67" stopColor="#0c1727" stopOpacity=".89"/><stop offset="1" stopColor="#0a1020" stopOpacity=".5"/>
      </linearGradient>
      <pattern id={id + 'mesh'} width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".55" fill="white" opacity=".28"/></pattern>
      <path id={id + 'kit'} d="M83 12Q110 27 137 12L178 26L213 67L183 95L163 77L168 175Q110 186 52 175L57 77L37 95L7 67L42 26Z"/>
    </defs>
    <use href={'#' + id + 'kit'} fill="var(--crest)" />
    <use href={'#' + id + 'kit'} fill={'url(#' + id + 'cloth)'} stroke="#d9f4ff" strokeOpacity=".38"/>
    <use href={'#' + id + 'kit'} fill={'url(#' + id + 'mesh)'}/>
    <path d="M83 12Q110 27 137 12Q133 35 110 39Q87 35 83 12Z" fill="#111e2d" stroke="#ffffff6b" strokeWidth="2"/>
    <path d="M42 26Q65 39 57 77M178 26Q155 39 163 77M14 60L44 88M206 60L176 88" fill="none" stroke="#ffffff9e" strokeWidth="3"/>
    <path d="M56 88L92 134L55 108L110 159L166 108L128 134L164 88L110 137Z" fill="var(--crest)" opacity=".68"/>
    <path d="M59 155L110 173L161 155L110 164Z" fill="#bcdcee" opacity=".48"/>
    <text x="110" y="62" fill="white" textAnchor="middle" fontSize={Math.min(18, 153 / Math.max(handle.length,1))}
      fontWeight="800" fontFamily="var(--font-display)">{handle}</text>
    <text x="110" y="108" fill="white" textAnchor="middle" fontSize={Math.min(47, 157 / (club?.shortName.length || 2))}
      fontWeight="800" fontFamily="var(--font-display)">{club?.shortName ?? 'FA'}</text>
  </svg>;
}

export function Dossier({ listing, home }: {listing: Listing; home?: Team}) {
  const { player, seller } = listing;
  const year = useCareerStore(s=>s.seasonYear);
  const pool = player.agentPool.map(k => AGENT_CATALOG.find(a => a.id === k));
  return <>
    <div className="mx-identity" style={clubColor(seller)}>
      <Kit handle={player.handle} club={seller}/>
      <div className="mx-identity-copy">
        <div className="mx-ovr"><strong>{player.rating}</strong> OVR</div>
        <h3>{player.handle}</h3><GenerationalBadge player={player}/>
        <div className="mx-line">{seller && <ClubMark team={seller} size="sm"/>}
          {seller?.shortName ?? '自由身'} · {playerRoleLabel[player.role]}{player.isIgl ? ' / 指挥' : ''}</div>
        <MarketAgeBadge player={player} year={year} detailed/>
      </div>
    </div>
    <div className="mx-profile">
      <PlayerSeasonAcs player={player}/>
      <PlayerMoraleBadge playerId={player.id}/>
      <div className="mx-line"><span className="mx-minor">国家/地区</span>
        {countryRegionLabel(player.nationality)} · {playerResidency(player) ?? '待核实'}{home && <em>{isImport(player, home) ? '外援' : '本土'}</em>}
        {player.customProfile?.academy && <em>潜力上限 POT {player.customProfile.academy.potential}</em>}
        <CustomMark id={player.id}/>
      </div>
      <div className="mx-ratings">{attributes.map(([id,label]) => <div key={id}>
        <span>{label}</span><strong>{player[id]}</strong><i><b style={{ width: player[id] + '%' }}/></i>
      </div>)}</div>
      <div className="mx-pool"><span className="mx-minor">英雄池</span>
        {pool.slice(0,4).map((agent, i) => <span className="mx-agent" key={player.agentPool[i]}>
          {agent && <img alt="" src={agent.iconPath} width="20" height="20"/>}{agent?.nameZh ?? player.agentPool[i]}</span>)}
        {pool.length > 4 && <span title={pool.slice(4).map(a => a?.nameZh).join('、')}>+{pool.length - 4}</span>}</div>
      <div className="mx-line"><span className="mx-minor">特质</span>
        {getPlayerTraits(player).map(id => <span className="mx-trait" key={id} title={TRAIT_DEFINITIONS[id].description}>
          {TRAIT_DEFINITIONS[id].name}</span>)}</div>
    </div>
  </>;
}
