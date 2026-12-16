import type { StarterReleaseReview } from '../../store/customPlayer';
import { WorkshopConfirm } from './PlayerWorkshop';

export function ConfirmCustomReplacement({ review, close, confirm }: {
  review: StarterReleaseReview; close: () => void; confirm: () => void;
}) {
  return <WorkshopConfirm title="确认替换首发" action="确认离队并替换"
    detail={review.outgoing + ' 将离队并进入自由市场，生涯战绩保留；' + review.incoming + ' 将加入首发。取消不会改动名单。'}
    onCancel={close} onAccept={confirm}/>;
}
