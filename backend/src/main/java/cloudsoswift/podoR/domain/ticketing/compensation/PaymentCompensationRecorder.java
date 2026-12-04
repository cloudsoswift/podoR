package cloudsoswift.podoR.domain.ticketing.compensation;

import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.LocalDateTime;

/**
 * 보상 취소 실패를 남긴다. 확정 트랜잭션(A) 안·afterCompletion·롤백 뒤 어디서 불려도 A 와 무관하게 커밋되도록
 * 항상 새 트랜잭션(REQUIRES_NEW)으로 저장한다. 기록 실패가 원래 확정 실패 처리를 깨뜨리지 않도록 예외를 던지지 않는다.
 */
@Slf4j
@Component
public class PaymentCompensationRecorder {

    private final PaymentCompensationRepository repository;
    private final TransactionTemplate tx;

    public PaymentCompensationRecorder(PaymentCompensationRepository repository,
                                       PlatformTransactionManager transactionManager) {
        this.repository = repository;
        this.tx = new TransactionTemplate(transactionManager);
        this.tx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    /** 최초 보상 취소 실패 기록. 같은 주문 기록이 이미 있으면 그대로 둔다. */
    public void recordFirstFailure(String orderNumber, String paymentKey, long amount, String code, String message) {
        try {
            tx.executeWithoutResult(status -> {
                if (repository.existsByOrderNumber(orderNumber)) return;
                repository.save(PaymentCompensation.firstFailure(orderNumber, paymentKey, amount, code, message,
                        LocalDateTime.now()));
            });
            log.warn("보상 취소 실패 — 자동 재시도 대기 orderNumber={} paymentKey={} amount={} code={}",
                    orderNumber, paymentKey, amount, code);
        } catch (DataIntegrityViolationException e) {
            // 같은 주문이 거의 동시에 기록돼 유니크 제약에 걸렸다 — 행은 이미 있다.
            log.info("보상 취소 실패 — 이미 기록됨 orderNumber={} code={}", orderNumber, code);
        } catch (RuntimeException e) {
            log.error("보상 취소 실패 기록 실패 — 수동 확인 필요 orderNumber={} paymentKey={} amount={} code={}",
                    orderNumber, paymentKey, amount, code, e);
        }
    }
}
