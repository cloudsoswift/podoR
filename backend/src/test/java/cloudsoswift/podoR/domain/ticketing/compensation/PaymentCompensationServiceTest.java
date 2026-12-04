package cloudsoswift.podoR.domain.ticketing.compensation;

import cloudsoswift.podoR.domain.event.entity.Event;
import cloudsoswift.podoR.domain.event.repository.EventRepository;
import cloudsoswift.podoR.domain.ticketing.compensation.PaymentCompensationService.Trigger;
import cloudsoswift.podoR.domain.ticketing.entity.Payment;
import cloudsoswift.podoR.domain.ticketing.entity.TicketingOrder;
import cloudsoswift.podoR.domain.ticketing.repository.PaymentRepository;
import cloudsoswift.podoR.domain.ticketing.repository.TicketingOrderRepository;
import cloudsoswift.podoR.domain.user.entity.User;
import cloudsoswift.podoR.domain.user.repository.UserRepository;
import cloudsoswift.podoR.domain.venue.entity.Venue;
import cloudsoswift.podoR.domain.venue.repository.VenueRepository;
import cloudsoswift.podoR.support.EntityFixtures;
import cloudsoswift.podoR.domain.ticketing.payment.MockPaymentGateway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** 시도 한 번의 규칙(조회 → 필요하면 새 멱등키로 취소 → 반영)을 실제 트랜잭션(H2)과 MockPaymentGateway 로 검증한다. */
@SpringBootTest
class PaymentCompensationServiceTest {

    @Autowired PaymentCompensationService service;
    @Autowired PaymentCompensationRepository repository;
    @Autowired MockPaymentGateway gateway;
    @Autowired JdbcTemplate jdbc;
    @Autowired UserRepository userRepository;
    @Autowired VenueRepository venueRepository;
    @Autowired EventRepository eventRepository;
    @Autowired TicketingOrderRepository orderRepository;
    @Autowired PaymentRepository paymentRepository;

    static final String ORDER = "N-1";
    static final String PK = "pk-1";
    static final long AMOUNT = 20000;

    Long seq;

    @BeforeEach
    void setUp() {
        gateway.reset();
        seq = save(ORDER, PK);
    }

    @AfterEach
    void tearDown() {
        repository.deleteAllInBatch();
        paymentRepository.deleteAllInBatch();
        orderRepository.deleteAllInBatch();
        eventRepository.deleteAllInBatch();
        venueRepository.deleteAllInBatch();
        userRepository.deleteAllInBatch();
        gateway.reset();
    }

    /** 이 주문번호의 주문을 결제 완료(PAID)로 만들고 결제에 paymentKey 를 남긴다 — 동시 확정이 이긴 상황. */
    private void paidOrder(String orderNumber, String paymentKey) {
        User user = userRepository.save(EntityFixtures.user("comp-user"));
        Venue venue = venueRepository.save(EntityFixtures.venue("comp-venue"));
        Event event = eventRepository.save(EntityFixtures.event(user, venue, "COMP-EVT", "COMP-SERIES"));
        TicketingOrder order = orderRepository.save(
                EntityFixtures.order(event, user, orderNumber, TicketingOrder.STATUS_PAID));
        Payment payment = Payment.ready(order, AMOUNT);
        payment.complete(paymentKey, "카드", LocalDateTime.now());
        paymentRepository.save(payment);
    }

    private Long save(String orderNumber, String paymentKey) {
        return repository.save(PaymentCompensation.firstFailure(orderNumber, paymentKey, AMOUNT,
                "PROVIDER_ERROR", "일시적인 오류", LocalDateTime.now())).getSeq();
    }

    private PaymentCompensation reload() {
        return reload(seq);
    }

    private PaymentCompensation reload(Long s) {
        return repository.findById(s).orElseThrow();
    }

    private void setAttemptStartedAt(Long s, LocalDateTime at) {
        jdbc.update("UPDATE payment_compensation SET attempt_started_at = ? WHERE seq = ?", Timestamp.valueOf(at), s);
    }

    private static void assertStatus(Throwable e, HttpStatus status) {
        assertThat(e).isInstanceOfSatisfying(ResponseStatusException.class,
                r -> assertThat(r.getStatusCode()).isEqualTo(status));
    }

    @Test
    void DONE_이면_새_멱등키로_취소하고_AUTO_RETRY_로_해결() {
        service.attempt(seq, Trigger.AUTO, null);

        assertThat(gateway.cancelCalls()).containsExactly(
                new MockPaymentGateway.CancelCall(PK, AMOUNT, "주문 확정 실패", "compensate-N-1-2"));
        PaymentCompensation c = reload();
        assertThat(c.getStatus()).isEqualTo(PaymentCompensation.STATUS_RESOLVED);
        assertThat(c.getResolution()).isEqualTo(PaymentCompensation.RESOLUTION_AUTO_RETRY);
        assertThat(c.getAttempts()).isEqualTo(2);
        assertThat(c.getResolvedBy()).isNull();
        assertThat(c.getResolvedAt()).isNotNull();
        assertThat(c.getAttemptStartedAt()).isNull();
    }

    @Test
    void 관리자_재시도_성공은_ADMIN_RETRY_와_처리자() {
        PaymentCompensation c = service.attempt(seq, Trigger.ADMIN, 9L);

        assertThat(c.getResolution()).isEqualTo(PaymentCompensation.RESOLUTION_ADMIN_RETRY);
        assertThat(c.getResolvedBy()).isEqualTo(9L);
        assertThat(reload().getResolution()).isEqualTo(PaymentCompensation.RESOLUTION_ADMIN_RETRY);
    }

    @Test
    void 이미_CANCELED_면_취소_호출없이_ALREADY_CANCELED() {
        gateway.stubLookup(PK, "CANCELED");

        service.attempt(seq, Trigger.AUTO, null);

        assertThat(gateway.cancelCalls()).isEmpty();
        assertThat(reload().getStatus()).isEqualTo(PaymentCompensation.STATUS_RESOLVED);
        assertThat(reload().getResolution()).isEqualTo(PaymentCompensation.RESOLUTION_ALREADY_CANCELED);
    }

    @ParameterizedTest
    @ValueSource(strings = {"NOT_FOUND", "EXPIRED", "ABORTED"})
    void 결제가_없거나_EXPIRED_ABORTED_면_NOT_APPROVED(String lookup) {
        if (lookup.equals("NOT_FOUND")) {
            gateway.failLookupFor(PK, "NOT_FOUND_PAYMENT", "존재하지 않는 결제 정보 입니다.");
        } else {
            gateway.stubLookup(PK, lookup);
        }

        service.attempt(seq, Trigger.AUTO, null);

        assertThat(gateway.cancelCalls()).isEmpty();
        assertThat(reload().getStatus()).isEqualTo(PaymentCompensation.STATUS_RESOLVED);
        assertThat(reload().getResolution()).isEqualTo(PaymentCompensation.RESOLUTION_NOT_APPROVED);
    }

    @Test
    void IN_PROGRESS_면_취소하지_않고_NOT_SETTLED_실패로_센다() {
        gateway.stubLookup(PK, "IN_PROGRESS");

        service.attempt(seq, Trigger.AUTO, null);

        assertThat(gateway.cancelCalls()).isEmpty();
        PaymentCompensation c = reload();
        assertThat(c.getStatus()).isEqualTo(PaymentCompensation.STATUS_RETRYING);
        assertThat(c.getAttempts()).isEqualTo(2);
        assertThat(c.getLastErrorCode()).isEqualTo("NOT_SETTLED");
        assertThat(c.getAttemptStartedAt()).isNull();
    }

    @Test
    void PARTIAL_CANCELED_면_자동처리하지_않고_UNRESOLVED() {
        gateway.stubLookup(PK, "PARTIAL_CANCELED");

        service.attempt(seq, Trigger.AUTO, null);

        assertThat(gateway.cancelCalls()).isEmpty();
        assertThat(reload().getStatus()).isEqualTo(PaymentCompensation.STATUS_UNRESOLVED);
        assertThat(reload().getLastErrorCode()).isEqualTo("UNEXPECTED_STATUS");
    }

    @Test
    void 조회가_실패하면_실패로_센다() {
        gateway.failLookupFor(PK, "GATEWAY_UNAVAILABLE", "결제 대행사 통신에 실패했습니다.");

        service.attempt(seq, Trigger.AUTO, null);

        assertThat(gateway.cancelCalls()).isEmpty();
        assertThat(reload().getStatus()).isEqualTo(PaymentCompensation.STATUS_RETRYING);
        assertThat(reload().getLastErrorCode()).isEqualTo("GATEWAY_UNAVAILABLE");
    }

    @Test
    void 취소가_ALREADY_CANCELED_PAYMENT_면_해결() {
        gateway.failCancelFor(PK, "ALREADY_CANCELED_PAYMENT", "이미 취소된 결제 입니다.");

        service.attempt(seq, Trigger.AUTO, null);

        assertThat(reload().getStatus()).isEqualTo(PaymentCompensation.STATUS_RESOLVED);
        assertThat(reload().getResolution()).isEqualTo(PaymentCompensation.RESOLUTION_ALREADY_CANCELED);
    }

    @Test
    void 자동_시도가_4회에_도달하면_UNRESOLVED() {
        gateway.failCancelFor(PK, "PROVIDER_ERROR", "x");
        service.attempt(seq, Trigger.AUTO, null);
        assertThat(reload().getStatus()).isEqualTo(PaymentCompensation.STATUS_RETRYING);
        assertThat(reload().getAttempts()).isEqualTo(2);

        gateway.failCancelFor(PK, "PROVIDER_ERROR", "x");
        service.attempt(seq, Trigger.AUTO, null);
        assertThat(reload().getStatus()).isEqualTo(PaymentCompensation.STATUS_RETRYING);
        assertThat(reload().getAttempts()).isEqualTo(3);

        gateway.failCancelFor(PK, "FAILED_REFUND_PROCESS", "은행 응답 지연");
        service.attempt(seq, Trigger.AUTO, null);
        PaymentCompensation c = reload();
        assertThat(c.getStatus()).isEqualTo(PaymentCompensation.STATUS_UNRESOLVED);
        assertThat(c.getAttempts()).isEqualTo(4);
        assertThat(c.getLastErrorCode()).isEqualTo("FAILED_REFUND_PROCESS");
        assertThat(gateway.cancelCalls()).extracting(MockPaymentGateway.CancelCall::idempotencyKey)
                .containsExactly("compensate-N-1-2", "compensate-N-1-3", "compensate-N-1-4");
    }

    @Test
    void 관리자_재시도가_실패하면_UNRESOLVED_로_남는다() {
        gateway.failCancelFor(PK, "PROVIDER_ERROR", "x");

        service.attempt(seq, Trigger.ADMIN, 9L);

        assertThat(reload().getStatus()).isEqualTo(PaymentCompensation.STATUS_UNRESOLVED);
        assertThat(reload().getAttempts()).isEqualTo(2);
    }

    @Test
    void 해결된_건은_재시도_409_이고_토스를_부르지_않는다() {
        service.resolveManually(seq, 9L, null);

        assertThatThrownBy(() -> service.attempt(seq, Trigger.ADMIN, 9L))
                .satisfies(e -> assertStatus(e, HttpStatus.CONFLICT));
        assertThat(gateway.lookupCalls()).isEmpty();
        assertThat(gateway.cancelCalls()).isEmpty();
    }

    @Test
    void 없는_건은_404() {
        assertThatThrownBy(() -> service.attempt(-1L, Trigger.ADMIN, 9L))
                .satisfies(e -> assertStatus(e, HttpStatus.NOT_FOUND));
    }

    @Test
    void 해결처리는_MANUAL_처리자_메모를_남기고_해결된_건은_409() {
        PaymentCompensation c = service.resolveManually(seq, 9L, "콘솔에서 환불");

        assertThat(c.getStatus()).isEqualTo(PaymentCompensation.STATUS_RESOLVED);
        assertThat(c.getResolution()).isEqualTo(PaymentCompensation.RESOLUTION_MANUAL);
        assertThat(c.getResolvedBy()).isEqualTo(9L);
        assertThat(c.getMemo()).isEqualTo("콘솔에서 환불");
        assertThat(reload().getResolvedAt()).isNotNull();
        assertThatThrownBy(() -> service.resolveManually(seq, 9L, null))
                .satisfies(e -> assertStatus(e, HttpStatus.CONFLICT));
        assertThat(gateway.lookupCalls()).isEmpty();
    }

    @Test
    void 다른_시도가_진행_중이면_409_이고_토스를_부르지_않는다() {
        AtomicReference<Throwable> adminError = new AtomicReference<>();
        gateway.onNextCancel(() -> {
            try {
                CompletableFuture.supplyAsync(() -> service.attempt(seq, Trigger.ADMIN, 9L)).join();
            } catch (RuntimeException e) {
                adminError.set(e.getCause());
            }
        });

        service.attempt(seq, Trigger.AUTO, null);

        assertStatus(adminError.get(), HttpStatus.CONFLICT);
        assertThat(gateway.lookupCalls()).hasSize(1);
        assertThat(gateway.cancelCalls()).hasSize(1);
        PaymentCompensation c = reload();
        assertThat(c.getResolution()).isEqualTo(PaymentCompensation.RESOLUTION_AUTO_RETRY);
        assertThat(c.getAttempts()).isEqualTo(2);
        assertThat(c.getAttemptStartedAt()).isNull();
    }

    @Test
    void 처리중_표시가_2분_지났으면_다시_시도한다() {
        setAttemptStartedAt(seq, LocalDateTime.now().minusMinutes(1));
        assertThatThrownBy(() -> service.attempt(seq, Trigger.ADMIN, 9L))
                .satisfies(e -> assertStatus(e, HttpStatus.CONFLICT));

        setAttemptStartedAt(seq, LocalDateTime.now().minusMinutes(3));
        service.attempt(seq, Trigger.ADMIN, 9L);

        assertThat(reload().getResolution()).isEqualTo(PaymentCompensation.RESOLUTION_ADMIN_RETRY);
    }

    @Test
    void 시도_도중_관리자가_해결처리하면_결과를_덮어쓰지_않는다() {
        gateway.onNextCancel(() -> CompletableFuture
                .runAsync(() -> service.resolveManually(seq, 9L, "콘솔에서 환불")).join());

        service.attempt(seq, Trigger.AUTO, null);

        PaymentCompensation c = reload();
        assertThat(c.getResolution()).isEqualTo(PaymentCompensation.RESOLUTION_MANUAL);
        assertThat(c.getResolvedBy()).isEqualTo(9L);
        assertThat(c.getAttemptStartedAt()).isNull();
        // 그 시도의 환불도 성공했다 — 관리자 메모는 두고, 실제로 환불됐다는 사실을 덧붙인다(콘솔에서 또 환불하지 않도록).
        assertThat(c.getMemo()).isEqualTo("콘솔에서 환불 / " + PaymentCompensation.NOTE_REFUNDED_DURING_RESOLVE);
    }

    @Test
    void 해결처리와_겹친_시도가_환불하지_않았으면_메모를_덧붙이지_않는다() {
        gateway.onNextCancel(() -> CompletableFuture
                .runAsync(() -> service.resolveManually(seq, 9L, "콘솔에서 환불")).join());
        gateway.failCancelFor(PK, "PROVIDER_ERROR", "일시적인 오류");

        service.attempt(seq, Trigger.AUTO, null);

        assertThat(reload().getMemo()).isEqualTo("콘솔에서 환불");
    }

    @Test
    void 메모가_길어도_환불_사실은_잘리지_않는다() {
        gateway.onNextCancel(() -> CompletableFuture
                .runAsync(() -> service.resolveManually(seq, 9L, "m".repeat(500))).join());

        service.attempt(seq, Trigger.AUTO, null);

        String memo = reload().getMemo();
        assertThat(memo).hasSize(PaymentCompensation.MAX_MESSAGE);
        assertThat(memo).endsWith(" / " + PaymentCompensation.NOTE_REFUNDED_DURING_RESOLVE);
    }

    @Test
    void retryAllRetrying_은_RETRYING_만_처리하고_한건_실패가_나머지를_막지_않는다() {
        Long failing = save("N-2", "pk-2");
        Long unresolved = save("N-3", "pk-3");
        gateway.failCancelFor("pk-3", "PROVIDER_ERROR", "x");
        service.attempt(unresolved, Trigger.ADMIN, 9L);   // 관리자 재시도 실패 → UNRESOLVED
        gateway.reset();
        gateway.failLookupFor("pk-2", "GATEWAY_UNAVAILABLE", "x");

        int processed = service.retryAllRetrying();

        assertThat(processed).isEqualTo(2);
        assertThat(gateway.lookupCalls()).containsExactlyInAnyOrder(PK, "pk-2");
        assertThat(reload(seq).getStatus()).isEqualTo(PaymentCompensation.STATUS_RESOLVED);
        assertThat(reload(failing).getStatus()).isEqualTo(PaymentCompensation.STATUS_RETRYING);
        assertThat(reload(unresolved).getStatus()).isEqualTo(PaymentCompensation.STATUS_UNRESOLVED);
    }

    @Test
    void retryAllRetrying_은_진행_중인_건을_건너뛴다() {
        setAttemptStartedAt(seq, LocalDateTime.now());

        int processed = service.retryAllRetrying();

        assertThat(processed).isZero();
        assertThat(gateway.lookupCalls()).isEmpty();
        assertThat(reload().getStatus()).isEqualTo(PaymentCompensation.STATUS_RETRYING);
    }

    @Test
    void 자동_시도는_RETRYING_이_아닌_건을_건드리지_않는다() {
        gateway.failCancelFor(PK, "PROVIDER_ERROR", "x");
        service.attempt(seq, Trigger.ADMIN, 9L);   // UNRESOLVED
        gateway.reset();

        assertThatThrownBy(() -> service.attempt(seq, Trigger.AUTO, null))
                .satisfies(e -> assertStatus(e, HttpStatus.CONFLICT));
        assertThat(gateway.lookupCalls()).isEmpty();
        assertThat(reload().getStatus()).isEqualTo(PaymentCompensation.STATUS_UNRESOLVED);
    }

    @Test
    void list_는_ALL_과_상태별로_거르고_잘못된_값은_400() {
        Long other = save("N-4", "pk-4");
        service.resolveManually(other, 9L, null);

        assertThat(service.list("RETRYING", PageRequest.of(0, 10)).getContent())
                .extracting(PaymentCompensation::getSeq).containsExactly(seq);
        assertThat(service.list("RESOLVED", PageRequest.of(0, 10)).getContent())
                .extracting(PaymentCompensation::getSeq).containsExactly(other);
        assertThat(service.list("ALL", PageRequest.of(0, 10)).getTotalElements()).isEqualTo(2);
        assertThat(service.list("UNRESOLVED", PageRequest.of(0, 10)).getTotalElements()).isZero();
        assertThatThrownBy(() -> service.list("foo", PageRequest.of(0, 10)))
                .satisfies(e -> assertStatus(e, HttpStatus.BAD_REQUEST));
    }

    @Test
    void 같은_paymentKey_로_주문이_결제완료면_환불하지_않고_ORDER_PAID_로_해결() {
        // 보상 취소가 실패한 직후 같은 결제의 다른 확정 요청이 이겨 주문이 정상 결제됐다 — 그 돈을 돌려주면 안 된다.
        paidOrder(ORDER, PK);

        service.attempt(seq, Trigger.AUTO, null);

        assertThat(gateway.cancelCalls()).isEmpty();
        PaymentCompensation c = reload();
        assertThat(c.getStatus()).isEqualTo(PaymentCompensation.STATUS_RESOLVED);
        assertThat(c.getResolution()).isEqualTo(PaymentCompensation.RESOLUTION_ORDER_PAID);
    }

    @Test
    void 주문이_다른_paymentKey_로_결제완료면_이_결제는_환불한다() {
        paidOrder(ORDER, "pk-other");

        service.attempt(seq, Trigger.AUTO, null);

        assertThat(gateway.cancelCalls()).hasSize(1);
        assertThat(reload().getResolution()).isEqualTo(PaymentCompensation.RESOLUTION_AUTO_RETRY);
    }
}
