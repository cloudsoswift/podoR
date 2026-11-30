package cloudsoswift.podoR.domain.ticketing.cancel;

/**
 * 공연장 배치 변경 일괄 취소에서 취소·환불에 실패한 주문 하나.
 *
 * @param code       PG 에러 코드(PG 밖의 실패면 예외 클래스 이름)
 * @param message    PG 가 준 사유(또는 예외 메시지)
 * @param pgFailure  PG 환불 호출이 실패했는지(false 면 동시 취소 충돌 등 DB 쪽 실패)
 */
public record FailedRefund(String orderNumber, String eventId, String code, String message, boolean pgFailure) {

    public static FailedRefund pg(String orderNumber, String eventId, String code, String message) {
        return new FailedRefund(orderNumber, eventId, code, message, true);
    }

    public static FailedRefund other(String orderNumber, String eventId, String code, String message) {
        return new FailedRefund(orderNumber, eventId, code, message, false);
    }
}
