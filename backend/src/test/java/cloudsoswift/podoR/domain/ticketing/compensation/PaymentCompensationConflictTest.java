package cloudsoswift.podoR.domain.ticketing.compensation;

import cloudsoswift.podoR.domain.ticketing.payment.PaymentGateway;
import cloudsoswift.podoR.domain.ticketing.repository.PaymentRepository;
import cloudsoswift.podoR.domain.ticketing.repository.TicketingOrderRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** 동시 요청이 겹친 순간(낙관적 락·유니크 충돌)을 저장소에서 직접 일으켜 확인한다. */
@ExtendWith(OutputCaptureExtension.class)
class PaymentCompensationConflictTest {

    final PaymentCompensationRepository repository = mock(PaymentCompensationRepository.class);
    final PlatformTransactionManager txManager = mock(PlatformTransactionManager.class);

    @Test
    void 해결처리가_다른_처리와_겹치면_409_와_새로고침_안내() {
        when(repository.findById(1L)).thenReturn(Optional.of(PaymentCompensation.firstFailure(
                "N-1", "pk-1", 20000, "PROVIDER_ERROR", "x", LocalDateTime.now())));
        when(repository.saveAndFlush(any())).thenThrow(
                new ObjectOptimisticLockingFailureException(PaymentCompensation.class, 1L));
        PaymentCompensationService service = new PaymentCompensationService(repository,
                mock(PaymentGateway.class), mock(TicketingOrderRepository.class), mock(PaymentRepository.class),
                txManager);

        assertThatThrownBy(() -> service.resolveManually(1L, 9L, null))
                .isInstanceOfSatisfying(ResponseStatusException.class, e -> {
                    assertThat(e.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
                    assertThat(e.getReason()).isEqualTo(PaymentCompensationService.MSG_CONFLICT);
                });
    }

    @Test
    void 같은_주문이_동시에_기록돼_유니크_충돌이면_이미_기록된_것으로_본다(CapturedOutput output) {
        when(repository.existsByOrderNumber("N-1")).thenReturn(false);
        when(repository.save(any())).thenThrow(new DataIntegrityViolationException("uk_payment_compensation_order"));
        PaymentCompensationRecorder recorder = new PaymentCompensationRecorder(repository, txManager);

        recorder.recordFirstFailure("N-1", "pk-1", 20000, "PROVIDER_ERROR", "x");

        assertThat(output).contains("보상 취소 실패 — 이미 기록됨");
        assertThat(output).doesNotContain("기록 실패 — 수동 확인 필요");
    }
}
