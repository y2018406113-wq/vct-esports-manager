import { useId } from 'react';
import { useCareerStore } from '../../store';
import { AI_TRANSFER_ACTIVITIES } from '../../types/transfer';

const settings = {
  conservative: ['保守', '偏好原阵容，联盟隔几个窗口才考虑一笔自主交易。'],
  standard: ['标准', '维持现有节奏，球队有位置缺口或补强机会才交易。'],
  active: ['活跃', '每次开窗可促成更多互换和免签，仍遵守预算、位置与外援规则。'],
} as const;

export function AiTransferActivity() {
  const current = useCareerStore(s => s.transferMarket?.aiActivity ?? 'standard');
  const select = useCareerStore(s => s.setAiTransferActivity);
  const hint = useId();
  return <fieldset className="my-2 min-w-0 rounded-md border border-line px-2.5 py-2">
    <legend className="px-1 text-xs font-bold text-ink">AI 转会活跃度</legend>
    <div className="flex flex-wrap gap-1.5" aria-describedby={hint}>
      {AI_TRANSFER_ACTIVITIES.map(value => <button key={value} type="button" aria-pressed={current === value}
        className={'min-h-8 rounded-sm border px-2.5 text-xs font-semibold ' +
          (current === value ? 'border-good bg-good/10 text-good' : 'border-line text-copy hover:text-ink')}
        onClick={() => select(value)}>{settings[value][0]}</button>)}
    </div>
    <p id={hint} className="mt-1 text-xs text-muted">{settings[current][1]}</p>
  </fieldset>;
}
