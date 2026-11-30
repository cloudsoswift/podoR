package cloudsoswift.podoR.domain.ticketing.cancel;

import org.springframework.http.HttpStatus;

import java.util.List;
import java.util.stream.Collectors;

/**
 * 공연장 배치 변경 일괄 취소 중 일부 주문의 취소·환불이 실패했다.
 * 성공한 주문은 각자 트랜잭션으로 이미 커밋됐고, 좌석맵 저장(바깥 트랜잭션)은 이 예외로 롤백된다.
 * PG 환불 실패가 하나라도 있으면 502, 모두 PG 밖의 실패(동시 취소 충돌 등)면 409.
 */
public class RefundFailedException extends RuntimeException {

    private final List<FailedRefund> failures;
    private final HttpStatus status;

    public RefundFailedException(List<FailedRefund> failures) {
        super(message(failures));
        this.failures = List.copyOf(failures);
        this.status = anyPgFailure(failures) ? HttpStatus.BAD_GATEWAY : HttpStatus.CONFLICT;
    }

    private static boolean anyPgFailure(List<FailedRefund> failures) {
        return failures.stream().anyMatch(FailedRefund::pgFailure);
    }

    private static String message(List<FailedRefund> failures) {
        String orders = failures.stream().map(FailedRefund::orderNumber).collect(Collectors.joining(", "));
        return anyPgFailure(failures)
                ? "환불에 실패한 예매가 있습니다: " + orders
                : "다른 요청과 동시에 처리돼 취소하지 못한 예매가 있습니다. 다시 저장해 주세요: " + orders;
    }

    public List<FailedRefund> getFailures() {
        return failures;
    }

    public HttpStatus getStatus() {
        return status;
    }
}
