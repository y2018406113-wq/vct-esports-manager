import { CAREER_DIFFICULTIES, isCareerDifficulty } from '../../data/careerDifficulty';
import { useCareerStore } from '../../store';

export function CareerDifficultySetting() {
  const difficulty = useCareerStore(s => s.careerDifficulty);
  const select = useCareerStore(s => s.setCareerDifficulty);
  return (
    <label className="mt-2 flex min-w-0 flex-col gap-1 text-xs text-copy">
      <span className="font-bold text-ink">生涯难度</span>
      <select aria-label="生涯难度" aria-describedby="career-difficulty-rules" value={difficulty}
        className="w-full min-w-0 rounded border border-border px-2 py-2 text-sm text-ink"
        onChange={event => { if (isCareerDifficulty(event.target.value)) select(event.target.value); }}>
        {Object.entries(CAREER_DIFFICULTIES).map(([id, mode]) => <option key={id} value={id}>{mode.label}</option>)}
      </select>
      <span id="career-difficulty-rules">{CAREER_DIFFICULTIES[difficulty].detail}</span>
      <span>从下一次结算起按新规则执行，不追溯已结算的比赛与账目。</span>
    </label>
  );
}
