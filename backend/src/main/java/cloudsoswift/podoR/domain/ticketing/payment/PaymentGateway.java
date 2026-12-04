package cloudsoswift.podoR.domain.ticketing.payment;

/** 결제 대행사(PG) 호출 추상화. 운영은 토스페이먼츠, 기본/테스트는 mock. */
public interface PaymentGateway {

    /** 결제 승인. 실패 시 {@link PaymentGatewayException}. */
    ConfirmResult confirm(String paymentKey, String orderId, long amount);

    /** 결제 취소(부분/전액). idempotencyKey 로 중복 취소를 막는다. 실패 시 {@link PaymentGatewayException}. */
    void cancel(String paymentKey, long cancelAmount, String reason, String idempotencyKey);

    /**
     * 결제 조회. 보상 취소 재시도 전에 실제 상태(이미 취소됐는지, 승인된 적이 있는지)를 확인하는 데 쓴다.
     * 없는 결제면 code {@code NOT_FOUND_PAYMENT} 의 {@link PaymentGatewayException}.
     */
    PaymentLookup lookup(String paymentKey);
}
