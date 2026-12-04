package cloudsoswift.podoR.domain.ticketing.compensation;

import cloudsoswift.podoR.domain.ticketing.entity.TicketingOrder;
import cloudsoswift.podoR.domain.ticketing.payment.PaymentGateway;
import cloudsoswift.podoR.domain.ticketing.payment.PaymentGatewayException;
import cloudsoswift.podoR.domain.ticketing.payment.PaymentLookup;
import cloudsoswift.podoR.domain.ticketing.repository.PaymentRepository;
import cloudsoswift.podoR.domain.ticketing.repository.TicketingOrderRepository;
import cloudsoswift.podoR.domain.ticketing.service.PaymentConfirmService;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.util.Set;

/**
 * 실패한 보상 취소의 재시도·관리자 처리.
 *
 * <p>시도 한 번 = 선점(시도 번호+1, 진행 중 표시) → 토스 결제 조회 → 승인 상태(DONE)일 때만 새 멱등키로 취소 → 결과 반영.
 * 토스는 같은 멱등키의 첫 응답(실패 포함)을 돌려주므로 재시도마다 키를 바꾸고, 대신 매번 조회로 이미 취소됐는지 확인한다.
 * 토스 호출은 DB 트랜잭션 밖에서 한다. 자동(스케줄러)·관리자 재시도가 같은 메서드를 쓴다.
 *
 * <p>취소 직전에 우리 주문도 확인한다: 보상 취소가 실패한 직후 같은 결제의 다른 확정 요청(이중 호출·새로고침)이
 * 이겨서 주문이 그 paymentKey 로 결제 완료됐을 수 있다. 그 돈은 표와 짝인 정상 결제이므로 돌려주지 않는다.
 */
@Slf4j
@Service
public class PaymentCompensationService {

    public enum Trigger { AUTO, ADMIN }

    static final String MSG_RESOLVED = "이미 처리된 항목입니다.";
    static final String MSG_IN_PROGRESS = "자동 재시도가 진행 중입니다. 잠시 후 다시 확인해 주세요.";
    static final String MSG_CONFLICT = "다른 처리와 겹쳤습니다. 목록을 새로고침해 주세요.";
    static final String ALL = "ALL";
    private static final Set<String> STATUSES = Set.of(PaymentCompensation.STATUS_RETRYING,
            PaymentCompensation.STATUS_UNRESOLVED, PaymentCompensation.STATUS_RESOLVED);

    private final PaymentCompensationRepository repository;
    private final PaymentGateway gateway;
    private final TicketingOrderRepository orderRepository;
    private final PaymentRepository paymentRepository;
    private final TransactionTemplate tx;

    public PaymentCompensationService(PaymentCompensationRepository repository, PaymentGateway gateway,
                                      TicketingOrderRepository orderRepository, PaymentRepository paymentRepository,
                                      PlatformTransactionManager transactionManager) {
        this.repository = repository;
        this.gateway = gateway;
        this.orderRepository = orderRepository;
        this.paymentRepository = paymentRepository;
        this.tx = new TransactionTemplate(transactionManager);
    }

    /** 선점한 시도의 정보(트랜잭션 밖 토스 호출에 쓴다). */
    private record Claimed(String orderNumber, String paymentKey, long amount, int attempt) {
    }

    /** 토스 쪽 결과. */
    private sealed interface Outcome {
        record Refunded() implements Outcome {}
        record Resolved(String resolution) implements Outcome {}
        record Failed(String code, String message) implements Outcome {}
        record Unresolved(String code, String message) implements Outcome {}
    }

    public PaymentCompensation attempt(Long seq, Trigger trigger, Long adminSeq) {
        Claimed claimed = claim(seq, trigger);
        Outcome outcome = callGateway(claimed);
        return apply(seq, outcome, trigger, adminSeq);
    }

    /** RETRYING 인 건을 모두 한 번씩 시도한다. 진행 중이거나 그사이 처리된 건은 건너뛴다. 시도한 건수를 돌려준다. */
    public int retryAllRetrying() {
        int processed = 0;
        for (Long seq : repository.findSeqsByStatus(PaymentCompensation.STATUS_RETRYING)) {
            try {
                attempt(seq, Trigger.AUTO, null);
                processed++;
            } catch (ResponseStatusException e) {
                log.debug("보상 재시도 건너뜀 seq={} reason={}", seq, e.getReason());
            } catch (RuntimeException e) {
                log.warn("보상 재시도 중 오류 seq={}", seq, e);
            }
        }
        return processed;
    }

    /** 토스를 부르지 않고 해결로 표시한다(콘솔에서 직접 환불했거나 돌려줄 돈이 없음을 확인한 경우). */
    public PaymentCompensation resolveManually(Long seq, Long adminSeq, String memo) {
        try {
            return tx.execute(status -> {
                PaymentCompensation c = find(seq);
                if (c.isResolved()) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, MSG_RESOLVED);
                }
                c.resolve(PaymentCompensation.RESOLUTION_MANUAL, adminSeq, memo, LocalDateTime.now());
                return repository.saveAndFlush(c);
            });
        } catch (OptimisticLockingFailureException e) {
            // 대개 방금 끝난 시도의 결과 반영과 겹친 경우다 — 진행 중이라고 하지 않고 새로 보라고 안내한다.
            throw new ResponseStatusException(HttpStatus.CONFLICT, MSG_CONFLICT);
        }
    }

    /** 상태별 목록. statusOrAll 은 RETRYING / UNRESOLVED / RESOLVED / ALL. */
    public Page<PaymentCompensation> list(String statusOrAll, Pageable pageable) {
        if (ALL.equals(statusOrAll)) {
            return repository.findAll(pageable);
        }
        if (!STATUSES.contains(statusOrAll)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "알 수 없는 상태입니다: " + statusOrAll);
        }
        return repository.findByStatus(statusOrAll, pageable);
    }

    private Claimed claim(Long seq, Trigger trigger) {
        try {
            return tx.execute(status -> {
                PaymentCompensation c = find(seq);
                if (c.isResolved()) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, MSG_RESOLVED);
                }
                if (trigger == Trigger.AUTO && !c.isRetrying()) {
                    // 자동 재시도는 RETRYING 만 — 관리자에게 넘어간 건(UNRESOLVED)을 다시 자동으로 돌리지 않는다.
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "자동 재시도 대상이 아닙니다.");
                }
                int attempt;
                try {
                    attempt = c.claimNextAttempt(LocalDateTime.now());
                } catch (AttemptInProgressException e) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, MSG_IN_PROGRESS);
                }
                repository.saveAndFlush(c);
                return new Claimed(c.getOrderNumber(), c.getPaymentKey(), c.getAmount(), attempt);
            });
        } catch (OptimisticLockingFailureException e) {
            // 거의 동시에 다른 요청이 먼저 선점했다
            throw new ResponseStatusException(HttpStatus.CONFLICT, MSG_IN_PROGRESS);
        }
    }

    private Outcome callGateway(Claimed c) {
        PaymentLookup lookup;
        try {
            lookup = gateway.lookup(c.paymentKey());
        } catch (PaymentGatewayException e) {
            if ("NOT_FOUND_PAYMENT".equals(e.code())) {
                return new Outcome.Resolved(PaymentCompensation.RESOLUTION_NOT_APPROVED);
            }
            return new Outcome.Failed(e.code(), e.getMessage());
        } catch (RuntimeException e) {
            return new Outcome.Failed(e.getClass().getSimpleName(), e.getMessage());
        }
        String status = lookup.status() == null ? "" : lookup.status();
        switch (status) {
            case "CANCELED":
                return new Outcome.Resolved(PaymentCompensation.RESOLUTION_ALREADY_CANCELED);
            case "EXPIRED", "ABORTED":
                return new Outcome.Resolved(PaymentCompensation.RESOLUTION_NOT_APPROVED);
            case "READY", "IN_PROGRESS":
                return new Outcome.Failed("NOT_SETTLED", "토스 결제가 아직 확정되지 않았습니다(" + status + ").");
            case "DONE":
                break;
            default:
                return new Outcome.Unresolved("UNEXPECTED_STATUS", "토스 결제 상태: " + status);
        }
        try {
            if (orderPaidWith(c.orderNumber(), c.paymentKey())) {
                return new Outcome.Resolved(PaymentCompensation.RESOLUTION_ORDER_PAID);
            }
        } catch (RuntimeException e) {
            // 주문 상태를 모르면 환불하지 않는다(정상 결제를 돌려줄 수 있다). 다음 시도에서 다시 본다.
            return new Outcome.Failed("ORDER_CHECK_FAILED", "주문 상태를 확인하지 못했습니다: " + e.getMessage());
        }
        try {
            gateway.cancel(c.paymentKey(), c.amount(), PaymentConfirmService.COMPENSATE_REASON,
                    "compensate-" + c.orderNumber() + "-" + c.attempt());
            return new Outcome.Refunded();
        } catch (PaymentGatewayException e) {
            if ("ALREADY_CANCELED_PAYMENT".equals(e.code())) {
                return new Outcome.Resolved(PaymentCompensation.RESOLUTION_ALREADY_CANCELED);
            }
            return new Outcome.Failed(e.code(), e.getMessage());
        } catch (RuntimeException e) {
            return new Outcome.Failed(e.getClass().getSimpleName(), e.getMessage());
        }
    }

    /** 이 주문이 이 paymentKey 로 결제 완료(PAID)인지. */
    private boolean orderPaidWith(String orderNumber, String paymentKey) {
        return Boolean.TRUE.equals(tx.execute(status -> orderRepository.findDetailByOrderNumber(orderNumber)
                .filter(o -> TicketingOrder.STATUS_PAID.equals(o.getStatus()))
                .flatMap(o -> paymentRepository.findByTicketingOrder_Seq(o.getSeq()))
                .map(p -> paymentKey.equals(p.getPaymentKey()))
                .orElse(false)));
    }

    private PaymentCompensation apply(Long seq, Outcome outcome, Trigger trigger, Long adminSeq) {
        Long resolvedBy = trigger == Trigger.ADMIN ? adminSeq : null;
        try {
            return tx.execute(status -> {
                PaymentCompensation c = find(seq);
                if (c.isResolved()) {
                    // 그사이 관리자가 해결 처리했다 — 그 결정을 덮어쓰지 않고 진행 중 표시만 지운다.
                    c.finishAttempt();
                    noteIfRefunded(c, outcome);
                    return repository.saveAndFlush(c);
                }
                LocalDateTime now = LocalDateTime.now();
                if (outcome instanceof Outcome.Refunded) {
                    c.resolve(trigger == Trigger.AUTO
                            ? PaymentCompensation.RESOLUTION_AUTO_RETRY
                            : PaymentCompensation.RESOLUTION_ADMIN_RETRY, resolvedBy, null, now);
                } else if (outcome instanceof Outcome.Resolved r) {
                    c.resolve(r.resolution(), resolvedBy, null, now);
                } else if (outcome instanceof Outcome.Failed f) {
                    c.recordFailure(f.code(), f.message(), trigger == Trigger.AUTO);
                } else if (outcome instanceof Outcome.Unresolved u) {
                    c.markUnresolved(u.code(), u.message());
                }
                return repository.saveAndFlush(c);
            });
        } catch (OptimisticLockingFailureException e) {
            // 반영 직전에 관리자가 해결 처리를 커밋했다. 그 결정을 존중한다.
            log.warn("보상 시도 결과 반영 충돌 — 다른 처리가 먼저 반영됨 seq={} outcome={}", seq, outcome, e);
            if (outcome instanceof Outcome.Refunded) {
                return noteRefundAfterConflict(seq, outcome);
            }
            return find(seq);
        }
    }

    /** 해결 처리와 겹친 시도가 실제로 환불했다면 그 사실을 메모에 남긴다(관리자가 콘솔에서 또 환불하지 않도록). */
    private void noteIfRefunded(PaymentCompensation c, Outcome outcome) {
        if (outcome instanceof Outcome.Refunded) {
            log.warn("해결 처리와 겹친 보상 재시도에서 환불 완료 seq={} orderNumber={}", c.getSeq(), c.getOrderNumber());
            c.appendNote(PaymentCompensation.NOTE_REFUNDED_DURING_RESOLVE);
        }
    }

    private PaymentCompensation noteRefundAfterConflict(Long seq, Outcome outcome) {
        try {
            return tx.execute(status -> {
                PaymentCompensation c = find(seq);
                if (c.isResolved()) {
                    noteIfRefunded(c, outcome);
                }
                return repository.saveAndFlush(c);
            });
        } catch (RuntimeException e) {
            log.error("보상 재시도 환불 완료를 기록하지 못함 — 수동 확인 필요 seq={}", seq, e);
            return find(seq);
        }
    }

    private PaymentCompensation find(Long seq) {
        return repository.findById(seq)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "보상 기록이 없습니다."));
    }
}
