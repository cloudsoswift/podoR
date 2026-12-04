package cloudsoswift.podoR.domain.ticketing.compensation;

import java.time.LocalDateTime;

/** 관리자 화면용 결제 보상 기록. */
public record PaymentCompensationResponse(
        Long seq,
        String orderNumber,
        String paymentKey,
        long amount,
        String status,
        int attempts,
        String lastErrorCode,
        String lastErrorMessage,
        LocalDateTime createdAt,
        LocalDateTime resolvedAt,
        String resolution,
        Long resolvedBy,
        String memo
) {
    public static PaymentCompensationResponse from(PaymentCompensation c) {
        return new PaymentCompensationResponse(c.getSeq(), c.getOrderNumber(), c.getPaymentKey(), c.getAmount(),
                c.getStatus(), c.getAttempts(), c.getLastErrorCode(), c.getLastErrorMessage(), c.getCreatedAt(),
                c.getResolvedAt(), c.getResolution(), c.getResolvedBy(), c.getMemo());
    }
}
