package cloudsoswift.podoR.domain.ticketing.compensation;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 실패한 보상 취소(RETRYING)를 5분마다 다시 시도한다. 총 {@value PaymentCompensation#MAX_ATTEMPTS}회 시도까지 실패하면
 * UNRESOLVED 로 관리자에게 넘어간다. 트랜잭션 프록시를 거치도록 {@link PaymentCompensationService} 와 빈을 나눴다.
 * {@code payment.compensation.retry.enabled=false} 면 빈을 만들지 않는다(테스트: 다른 테스트의 기록을 건드리지 않게).
 */
@Slf4j
@Component
@ConditionalOnProperty(name = "payment.compensation.retry.enabled", havingValue = "true", matchIfMissing = true)
@RequiredArgsConstructor
public class PaymentCompensationRetryScheduler {

    private final PaymentCompensationService service;

    @Scheduled(fixedDelayString = "PT5M")
    public void run() {
        int processed = service.retryAllRetrying();
        if (processed > 0) {
            log.info("retried {} failed payment compensation(s)", processed);
        }
    }
}
