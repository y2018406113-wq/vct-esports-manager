import type { PersonalSideSkills, Player, PlayerAttributes } from '../types';
import { RATING_DIMENSIONS } from './playerRatingsV23';
import { computeLegacyPlayerRating } from './teams2026';

export const NEUTRAL_SIDE_SKILL = 80;
export const MIN_SKILL = 50;
export const MAX_SKILL = 99;

export function validSkillScore(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= MIN_SKILL && value <= MAX_SKILL;
}

export function sideSkillScore(value: unknown): number {
  return validSkillScore(value) ? value : NEUTRAL_SIDE_SKILL;
}

// Personal practice is a bounded aim adjustment, not Team.attackRating/defenseRating.
// The same scale drives the live aim, first-sight reaction and 50:50 OVR projection.
function aimOffset(value: unknown): number {
  return (sideSkillScore(value) - NEUTRAL_SIDE_SKILL) * 0.35;
}

export function aimOnSide(aim: number, player: Player | undefined, defending: boolean | undefined): number {
  const skills = player?.customProfile;
  if (!skills || defending === undefined) return aim;
  const skill = defending ? skills.defenseSkill : skills.attackSkill;
  return skill === undefined || skill === NEUTRAL_SIDE_SKILL ? aim : aim + aimOffset(skill);
}

export function projectCustomRating(draft: PlayerAttributes & PersonalSideSkills, previous?: Player): number {
  const old = previous?.customProfile;
  const attack = draft.attackSkill ?? old?.attackSkill;
  const defense = draft.defenseSkill ?? old?.defenseSkill;
  // A biographical edit must not erase the OVR earned in career development.
  if (previous && sideSkillScore(attack) === sideSkillScore(old?.attackSkill) &&
      sideSkillScore(defense) === sideSkillScore(old?.defenseSkill) &&
      RATING_DIMENSIONS.every(k => draft[k] === previous[k])) return previous.rating;
  return computeLegacyPlayerRating({
    ...draft, aim: draft.aim + (aimOffset(attack) + aimOffset(defense)) / 2,
  });
}
