package cloudsoswift.podoR.domain.ticketing.compensation;

import jakarta.persistence.*;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.time.Duration;
import java.time.LocalDateTime;

/**
 * 실패한 보상 취소 한 건. 승인 뒤 주문 확정이 실패해 토스 전액 취소를 불렀는데 그것마저 실패한 경우 남는다.
 * 자동 재시도(5분 주기, 총 {@value #MAX_ATTEMPTS}회 시도)와 관리자 처리의 대상이며, 해결돼도 지우지 않는다.
 *
 * <p>상태: RETRYING(자동 재시도 남음) → UNRESOLVED(자동 재시도 소진·자동 판단 불가, 관리자 처리) → RESOLVED.
 * attemptStartedAt 은 진행 중인 시도의 표시로, {@link #ATTEMPT_LOCK} 안에서는 다른 시도를 받지 않는다.
 */
@Entity
@Table(name = "payment_compensation")
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class PaymentCompensation {

    public static final String STATUS_RETRYING = "RETRYING";
    public static final String STATUS_UNRESOLVED = "UNRESOLVED";
    public static final String STATUS_RESOLVED = "RESOLVED";

    public static final String RESOLUTION_AUTO_RETRY = "AUTO_RETRY";
    public static final String RESOLUTION_ADMIN_RETRY = "ADMIN_RETRY";
    public static final String RESOLUTION_ALREADY_CANCELED = "ALREADY_CANCELED";
    public static final String RESOLUTION_NOT_APPROVED = "NOT_APPROVED";
    public static final String RESOLUTION_MANUAL = "MANUAL";
    /** 같은 결제로 주문이 결제 완료됨(동시 확정이 이김) — 돌려줄 돈이 아니다. */
    public static final String RESOLUTION_ORDER_PAID = "ORDER_PAID";

    /** 해결 처리와 겹친 재시도가 실제로 환불에 성공했을 때 메모에 덧붙이는 문구. */
    public static final String NOTE_REFUNDED_DURING_RESOLVE = "[시스템] 해결 처리와 겹친 재시도에서 토스 환불이 완료됨";

    /** 최초 보상 취소 1회 + 자동 재시도 3회. */
    public static final int MAX_ATTEMPTS = 4;
    /** 진행 중 표시가 유효한 시간. 이보다 오래된 표시는 처리 도중 서버가 죽은 흔적으로 보고 무시한다. */
    public static final Duration ATTEMPT_LOCK = Duration.ofMinutes(2);

    static final int MAX_CODE = 50;
    static final int MAX_MESSAGE = 500;

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long seq;

    @Column(name = "order_number", nullable = false, unique = true, length = 100)
    private String orderNumber;

    @Column(name = "payment_key", nullable = false, length = 255)
    private String paymentKey;

    @Column(nullable = false)
    private long amount;

    @Column(nullable = false, length = 20)
    private String status;

    @Column(nullable = false)
    private int attempts;

    @Column(name = "last_error_code", length = MAX_CODE)
    private String lastErrorCode;

    @Column(name = "last_error_message", length = MAX_MESSAGE)
    private String lastErrorMessage;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    @Column(name = "resolved_at")
    private LocalDateTime resolvedAt;

    @Column(length = 20)
    private String resolution;

    @Column(name = "resolved_by")
    private Long resolvedBy;

    @Column(length = MAX_MESSAGE)
    private String memo;

    @Column(name = "attempt_started_at")
    private LocalDateTime attemptStartedAt;

    @Version
    @Column(nullable = false)
    private long version;

    /** 최초 보상 취소가 실패했을 때의 기록. 자동 재시도 대상(RETRYING), 시도 1회. */
    public static PaymentCompensation firstFailure(String orderNumber, String paymentKey, long amount,
                                                   String code, String message, LocalDateTime now) {
        PaymentCompensation c = new PaymentCompensation();
        c.orderNumber = orderNumber;
        c.paymentKey = paymentKey;
        c.amount = amount;
        c.status = STATUS_RETRYING;
        c.attempts = 1;
        c.lastErrorCode = truncate(code, MAX_CODE);
        c.lastErrorMessage = truncate(message, MAX_MESSAGE);
        c.createdAt = now;
        return c;
    }

    public boolean isResolved() {
        return STATUS_RESOLVED.equals(status);
    }

    public boolean isRetrying() {
        return STATUS_RETRYING.equals(status);
    }

    /**
     * 다음 시도를 선점한다: 시도 번호를 올리고 진행 중 표시를 남긴다.
     *
     * @return 이번 시도 번호(멱등키에 쓴다)
     * @throws IllegalStateException       이미 해결됨
     * @throws AttemptInProgressException 다른 시도가 {@link #ATTEMPT_LOCK} 안에 시작돼 진행 중
     */
    public int claimNextAttempt(LocalDateTime now) {
        if (isResolved()) {
            throw new IllegalStateException("이미 해결된 보상 기록입니다. seq=" + seq);
        }
        if (attemptStartedAt != null && attemptStartedAt.isAfter(now.minus(ATTEMPT_LOCK))) {
            throw new AttemptInProgressException();
        }
        attempts++;
        attemptStartedAt = now;
        return attempts;
    }

    /** 진행 중 표시를 지운다. */
    public void finishAttempt() {
        attemptStartedAt = null;
    }

    /** 시도 실패. 자동 재시도가 허용되고 횟수가 남았으면 RETRYING, 아니면 UNRESOLVED. */
    public void recordFailure(String code, String message, boolean autoRetryAllowed) {
        lastErrorCode = truncate(code, MAX_CODE);
        lastErrorMessage = truncate(message, MAX_MESSAGE);
        status = autoRetryAllowed && attempts < MAX_ATTEMPTS ? STATUS_RETRYING : STATUS_UNRESOLVED;
        finishAttempt();
    }

    /** 자동으로 판단할 수 없는 상태 — 관리자에게 넘긴다. */
    public void markUnresolved(String code, String message) {
        lastErrorCode = truncate(code, MAX_CODE);
        lastErrorMessage = truncate(message, MAX_MESSAGE);
        status = STATUS_UNRESOLVED;
        finishAttempt();
    }

    /** 해결. resolvedBy 는 관리자 user seq(자동이면 null). */
    public void resolve(String resolution, Long resolvedBy, String memo, LocalDateTime now) {
        status = STATUS_RESOLVED;
        this.resolution = resolution;
        this.resolvedBy = resolvedBy;
        this.memo = truncate(memo, MAX_MESSAGE);
        resolvedAt = now;
        finishAttempt();
    }

    /** 메모 끝에 시스템 문구를 덧붙인다. 길이를 넘으면 기존 메모 쪽을 잘라 문구는 온전히 남긴다. */
    public void appendNote(String note) {
        if (memo == null || memo.isEmpty()) {
            memo = truncate(note, MAX_MESSAGE);
            return;
        }
        String sep = " / ";
        int room = Math.max(0, MAX_MESSAGE - sep.length() - note.length());
        memo = truncate(memo, room) + sep + note;
    }

    static String truncate(String s, int max) {
        if (s == null) return null;
        return s.length() > max ? s.substring(0, max) : s;
    }
}
