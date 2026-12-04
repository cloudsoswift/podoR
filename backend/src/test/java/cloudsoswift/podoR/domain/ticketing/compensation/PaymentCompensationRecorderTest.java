package cloudsoswift.podoR.domain.ticketing.compensation;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest
class PaymentCompensationRecorderTest {

    @Autowired PaymentCompensationRecorder recorder;
    @Autowired PaymentCompensationRepository repository;

    @AfterEach
    void tearDown() {
        repository.deleteAllInBatch();
    }

    @Test
    void 같은_주문을_두번_기록해도_한_건() {
        recorder.recordFirstFailure("REC-1", "pk-1", 20000, "PROVIDER_ERROR", "일시적인 오류");
        recorder.recordFirstFailure("REC-1", "pk-1", 20000, "COMMON_ERROR", "또 실패");

        assertThat(repository.count()).isEqualTo(1);
        PaymentCompensation c = repository.findAll().get(0);
        assertThat(c.getAttempts()).isEqualTo(1);
        assertThat(c.getLastErrorCode()).isEqualTo("PROVIDER_ERROR");
        assertThat(c.getStatus()).isEqualTo(PaymentCompensation.STATUS_RETRYING);
        assertThat(c.getCreatedAt()).isNotNull();
    }

    @Test
    void 긴_오류_코드와_메시지는_컬럼_길이로_잘린다() {
        recorder.recordFirstFailure("REC-2", "pk-2", 1000, "C".repeat(80), "m".repeat(900));

        PaymentCompensation c = repository.findAll().get(0);
        assertThat(c.getLastErrorCode()).hasSize(50);
        assertThat(c.getLastErrorMessage()).hasSize(500);
    }
}
