package cloudsoswift.podoR.domain.ticketing.cancel;

import cloudsoswift.podoR.domain.ticketing.entity.CancelReason;
import cloudsoswift.podoR.domain.ticketing.entity.TicketingItem;
import cloudsoswift.podoR.domain.ticketing.entity.TicketingOrder;
import org.springframework.stereotype.Component;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 현재 환불 정책: 수수료 없이 전액 환불.
 * 관객 취소는 회차의 취소 마감 시각({@code Event.refundCloseDate})부터 막고,
 * 공연장 배치 변경 취소는 마감과 무관하게 허용한다.
 * 마감은 회차의 현재 값을 따른다(이미 팔린 표도 같다 — 주문에 스냅샷하지 않는다).
 */
@Component
public class DefaultRefundPolicy implements RefundPolicy {

    @Override
    public RefundDecision evaluate(TicketingOrder order, List<TicketingItem> items, CancelReason reason, LocalDateTime now) {
        if (reason == CancelReason.USER && !now.isBefore(userCancelDeadline(order))) {
            return RefundDecision.denied("취소 마감 시각이 지나 취소할 수 없습니다.");
        }
        return RefundDecision.fullRefund(items);
    }

    @Override
    public LocalDateTime userCancelDeadline(TicketingOrder order) {
        return order.getEvent().getRefundCloseDate();
    }
}
