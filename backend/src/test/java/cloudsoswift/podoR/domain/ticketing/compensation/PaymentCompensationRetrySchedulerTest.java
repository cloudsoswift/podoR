package cloudsoswift.podoR.domain.ticketing.compensation;

import cloudsoswift.podoR.domain.ticketing.payment.MockPaymentGateway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;

import java.time.LocalDateTime;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 테스트에서는 payment.compensation.retry.enabled=false 라 스케줄러 빈이 없다(다른 테스트의 RETRYING 기록을 건드리지 않게).
 * 그래서 직접 만들어 프록시된 서비스를 넘긴다.
 */
@SpringBootTest
class PaymentCompensationRetrySchedulerTest {

    @Autowired ApplicationContext context;
    @Autowired PaymentCompensationService service;
    @Autowired PaymentCompensationRepository repository;
    @Autowired MockPaymentGateway gateway;

    @AfterEach
    void tearDown() {
        repository.deleteAllInBatch();
        gateway.reset();
    }

    @Test
    void 테스트에서는_스케줄러_빈이_없다() {
        assertThat(context.getBeanNamesForType(PaymentCompensationRetryScheduler.class)).isEmpty();
    }

    @Test
    void run_은_RETRYING_건을_재시도한다() {
        gateway.reset();
        Long seq = repository.save(PaymentCompensation.firstFailure("SCH-1", "pk-s1", 5000,
                "PROVIDER_ERROR", "x", LocalDateTime.now())).getSeq();

        new PaymentCompensationRetryScheduler(service).run();

        PaymentCompensation c = repository.findById(seq).orElseThrow();
        assertThat(c.getStatus()).isEqualTo(PaymentCompensation.STATUS_RESOLVED);
        assertThat(c.getResolution()).isEqualTo(PaymentCompensation.RESOLUTION_AUTO_RETRY);
    }
}
