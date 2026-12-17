package cloudsoswift.podoR.domain.ticketing.service;

import cloudsoswift.podoR.common.seat.SeatVersionGenerator;
import cloudsoswift.podoR.domain.event.entity.Event;
import cloudsoswift.podoR.domain.event.entity.EventSeat;
import cloudsoswift.podoR.domain.event.entity.SeatStatus;
import cloudsoswift.podoR.domain.event.repository.EventRepository;
import cloudsoswift.podoR.domain.event.repository.EventSeatRepository;
import cloudsoswift.podoR.domain.event.repository.EventSeriesRepository;
import cloudsoswift.podoR.domain.queue.WaitingQueueService;
import cloudsoswift.podoR.domain.seatview.cache.SeatViewSnapshotCache;
import cloudsoswift.podoR.domain.ticketing.dto.HoldResponse;
import cloudsoswift.podoR.domain.ticketing.dto.PreparedOrderResponse;
import cloudsoswift.podoR.domain.ticketing.dto.SeatQuotaResponse;
import cloudsoswift.podoR.domain.ticketing.dto.TicketingOrderDetailResponse;
import cloudsoswift.podoR.domain.ticketing.dto.TicketingOrderSummaryResponse;
import cloudsoswift.podoR.domain.ticketing.cancel.CancellationService;
import cloudsoswift.podoR.domain.ticketing.entity.CancelReason;
import cloudsoswift.podoR.domain.ticketing.entity.Payment;
import cloudsoswift.podoR.domain.ticketing.entity.TicketingItem;
import cloudsoswift.podoR.domain.ticketing.entity.TicketingOrder;
import cloudsoswift.podoR.domain.ticketing.hold.SeatHoldService;
import cloudsoswift.podoR.domain.ticketing.payment.PaymentProperties;
import cloudsoswift.podoR.domain.ticketing.repository.PaymentRepository;
import cloudsoswift.podoR.domain.ticketing.repository.TicketingItemRepository;
import cloudsoswift.podoR.domain.ticketing.repository.TicketingOrderRepository;
import cloudsoswift.podoR.domain.user.entity.User;
import cloudsoswift.podoR.domain.user.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

/**
 * 예매(TicketingOrder) 읽기 측. 추후 예매 생성 등 쓰기 기능을 확장해야 함.
 */
@Service
@Transactional(readOnly = true)
@Slf4j
@RequiredArgsConstructor
public class TicketingOrderService {

    private final TicketingOrderRepository ticketingOrderRepository;
    private final EventRepository eventRepository;
    private final EventSeatRepository eventSeatRepository;
    private final EventSeriesRepository eventSeriesRepository;
    private final TicketingItemRepository ticketingItemRepository;
    private final PaymentRepository paymentRepository;
    private final UserRepository userRepository;
    private final SeatHoldService seatHoldService;
    private final SeatVersionGenerator seatVersionGenerator;
    private final SeatViewSnapshotCache snapshotCache;
    private final WaitingQueueService waitingQueue;
    private final CancellationService cancellationService;
    private final PaymentProperties paymentProperties;

    private static final int DEFAULT_MAX_SEATS_PER_PERSON = 4;
    private static final int MAX_ORDER_NAME_LENGTH = 100;
    /** PostgreSQL FK 위반 SQLState. */
    private static final String FOREIGN_KEY_VIOLATION = "23503";
    private static final List<String> VISIBLE_STATUSES = List.of(
            TicketingOrder.STATUS_PAID, TicketingOrder.STATUS_PARTIALLY_CANCELLED, TicketingOrder.STATUS_CANCELLED);

    public enum DateBasis { BOOKED, WATCHED }

    public List<TicketingOrderSummaryResponse> getMyOrders(Long userSeq, DateBasis basis, int year, int month) {
        LocalDateTime start = LocalDateTime.of(year, month, 1, 0, 0);
        LocalDateTime end = start.plusMonths(1);
        List<TicketingOrder> orders = (basis == DateBasis.WATCHED)
                ? ticketingOrderRepository.findByUserAndEventDateInRange(userSeq, start, end)
                : ticketingOrderRepository.findByUserAndOrderedAtInRange(userSeq, start, end);
        return orders.stream().map(TicketingOrderSummaryResponse::new).toList();
    }

    public TicketingOrderDetailResponse getMyOrder(Long userSeq, String orderNumber) {
        TicketingOrder order = ticketingOrderRepository.findDetailByOrderNumber(orderNumber)
                .filter(o -> o.getUser().getSeq().equals(userSeq))
                .filter(o -> VISIBLE_STATUSES.contains(o.getStatus())) // 결제 전·실패·만료 주문은 없는 것으로 본다
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found"));
        return new TicketingOrderDetailResponse(order, cancellationService.userCancelDeadline(order));
    }

    /** "결제하기": 선택 좌석을 일괄 선점. 충돌/한도초과 시 409. */
    @Transactional(readOnly = true)
    public HoldResponse hold(String eventId, Long userSeq, List<Long> seatSeqs) {
        if (seatSeqs == null || seatSeqs.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "no seats");
        }
        Event event = findEvent(eventId);
        rejectIfTicketingClosed(event);
        String seriesId = event.getSeriesId();

        List<EventSeat> seats = eventSeatRepository.findAllById(seatSeqs);
        if (seats.size() != seatSeqs.size()
                || seats.stream().anyMatch(s -> !s.getEvent().getSeq().equals(event.getSeq()))
                || seats.stream().anyMatch(s -> s.getStatus() != SeatStatus.AVAILABLE)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "일부 좌석을 예매할 수 없습니다.");
        }
        // 이미 본인이 잡은 좌석은 새 요청분에서 제외(중복 집계 방지)
        int alreadyOwned = seatHoldService.ownedAmong(userSeq, seriesId, seatSeqs).size();
        int requestedNew = seatSeqs.size() - alreadyOwned;
        enforceLimit(userSeq, seriesId, requestedNew, true);

        List<Long> conflicts = seatHoldService.tryHoldAll(userSeq, seriesId, seatSeqs);
        if (!conflicts.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 선점된 좌석: " + conflicts);
        }
        return new HoldResponse(seatSeqs, LocalDateTime.now().plusMinutes(5));
    }

    /**
     * 예매 마감이 지난 회차는 새 선점·결제 대기 주문을 받지 않는다(409).
     * 결제 확정은 막지 않는다 — 마감 전에 만든 결제 대기 주문은 끝까지 결제할 수 있어야 한다.
     */
    private static void rejectIfTicketingClosed(Event event) {
        if (event.isTicketingClosed(LocalDateTime.now())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "예매가 마감된 회차입니다.");
        }
    }

    /** 결제창 이탈 시: 지정 좌석 선점 해제. */
    @Transactional(readOnly = true)
    public void releaseHolds(String eventId, Long userSeq, List<Long> seatSeqs) {
        if (seatSeqs == null || seatSeqs.isEmpty()) return;
        Event event = findEvent(eventId);
        seatHoldService.release(userSeq, event.getSeriesId(), seatSeqs);
    }

    /** 좌석 페이지 카운터용: 이 시리즈에서 내가 쓴 좌석수(paid+held)와 1인 한도. */
    public SeatQuotaResponse getMyQuota(String eventId, Long userSeq) {
        Event event = findEvent(eventId);
        String seriesId = event.getSeriesId();
        int max = eventSeriesRepository.findBySeriesId(seriesId)
                .map(cloudsoswift.podoR.domain.event.entity.EventSeries::getMaxSeatsPerPerson)
                .filter(Objects::nonNull)
                .orElse(DEFAULT_MAX_SEATS_PER_PERSON);
        long paid = ticketingItemRepository.countPaidSeatsInSeries(userSeq, seriesId);
        int held = seatHoldService.heldCountInSeries(userSeq, seriesId);
        return new SeatQuotaResponse(paid + held, max);
    }

    /**
     * 결제 준비: 선점을 재검증하고 PENDING 주문 + READY 결제를 만든다(좌석은 아직 팔지 않는다).
     * 같은 사용자·회차에 PENDING 이 있으면 좌석 집합이 같을 때 그대로 돌려주고(만료 시계는 갱신),
     * 다르면 기존 주문을 FAILED(REPLACED)로 닫고 새로 만든다. 같은 좌석의 여분(동시 준비)은 FAILED(DUPLICATE).
     * 선점은 PENDING TTL 로 연장한다.
     */
    @Transactional
    public PreparedOrderResponse prepareOrder(String eventId, Long userSeq, List<Long> seatSeqs) {
        if (seatSeqs == null || seatSeqs.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "no seats");
        }
        Event event = findEvent(eventId);
        rejectIfTicketingClosed(event);
        String seriesId = event.getSeriesId();
        if (!seatHoldService.ownsAll(userSeq, seatSeqs)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "선점이 만료되었거나 유효하지 않습니다.");
        }
        enforceLimit(userSeq, seriesId, seatSeqs.size(), false);

        List<EventSeat> seats = eventSeatRepository.findAllById(seatSeqs);
        if (seats.size() != seatSeqs.size()
                || seats.stream().anyMatch(s -> s.getStatus() != SeatStatus.AVAILABLE)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "좌석 정보가 유효하지 않습니다.");
        }

        // 동시 준비(여러 탭)로 PENDING 이 둘 이상일 수 있다. 같은 좌석 집합의 최신 1건만 살리고 나머지는 닫는다.
        Set<Long> requested = new HashSet<>(seatSeqs);
        List<TicketingOrder> pendings = ticketingOrderRepository.findPendingByUserAndEvent(userSeq, event.getSeq());
        TicketingOrder order = pendings.stream()
                .filter(p -> new HashSet<>(p.eventSeatSeqs()).equals(requested))
                .findFirst().orElse(null);
        for (TicketingOrder p : pendings) {
            if (p == order) continue;
            if (new HashSet<>(p.eventSeatSeqs()).equals(requested)) {
                closeReplaced(p, "DUPLICATE", "같은 좌석의 중복 주문");
            } else {
                closeReplaced(p, "REPLACED", "다른 좌석으로 다시 주문");
            }
        }
        if (order != null) {
            // 재사용: 선점을 아래에서 다시 연장하므로 방치 만료 시계도 함께 되돌린다(안 그러면 14분에 새로고침한 주문이 1분 뒤 만료).
            order.renewPending(LocalDateTime.now());
        } else {
            User user = userRepository.findById(userSeq)
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "user not found"));
            order = TicketingOrder.pending(event, user, generateOrderNumber(), seats);
            // ID 가 IDENTITY 라 save 시점에 INSERT·FK 검사가 일어난다. 좌석맵 저장이 이 회차 좌석을 잠그고 지우면
            // 여기서 잠금을 기다렸다가 FK 위반으로 실패한다 — 500 이 아니라 좌석을 다시 고르라는 409 로 응답한다.
            // FK 위반(23503)만 바꾼다. 주문번호 중복 같은 다른 무결성 오류는 원인이 가려지지 않게 그대로 던진다.
            try {
                ticketingOrderRepository.save(order);
                paymentRepository.save(Payment.ready(order, order.getTotalPrice()));
            } catch (DataIntegrityViolationException e) {
                if (!FOREIGN_KEY_VIOLATION.equals(sqlState(e))) throw e;
                log.warn("좌석맵 변경으로 회차 좌석이 지워져 주문 생성 실패 eventId={} userSeq={} seatSeqs={}",
                        eventId, userSeq, seatSeqs, e);
                throw new ResponseStatusException(HttpStatus.CONFLICT, "좌석 정보가 변경되었습니다. 좌석을 다시 선택해 주세요.");
            }
        }

        seatHoldService.extend(userSeq, seriesId, seatSeqs, paymentProperties.pendingTtl());
        return new PreparedOrderResponse(order.getOrderNumber(), order.getTotalPrice(),
                orderName(event, seatSeqs.size()));
    }

    /** Hibernate·Spring 이 감싼 원인 사슬에서 SQLException 의 SQLState 를 찾는다. */
    private static String sqlState(Throwable e) {
        for (Throwable t = e; t != null; t = t.getCause()) {
            if (t instanceof java.sql.SQLException sql) return sql.getSQLState();
        }
        return null;
    }

    private void closeReplaced(TicketingOrder old, String code, String message) {
        old.markFailed();
        Payment payment = old.getPayment();
        if (payment == null && old.getSeq() != null) {
            payment = paymentRepository.findByTicketingOrder_Seq(old.getSeq()).orElse(null);
        }
        if (payment != null) payment.fail(code, message);
    }

    private static String orderName(Event event, int seatCount) {
        String name = event.getTitle() + " (" + seatCount + "석)";
        return name.length() > MAX_ORDER_NAME_LENGTH ? name.substring(0, MAX_ORDER_NAME_LENGTH) : name;
    }

    /**
     * 결제 확정 후처리(커밋 뒤에 호출): 선점 해제, 좌석맵 캐시 비우기, 대기열 슬롯 반납.
     * Redis 만 건드리므로 DB 트랜잭션에 참여하지 않는다.
     */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public void finishConfirmed(String eventId, Long userSeq, String seriesId, List<Long> seatSeqs) {
        seatHoldService.release(userSeq, seriesId, seatSeqs);
        snapshotCache.evict(eventId);
        // 주문이 끝났으면 대기열 슬롯을 즉시 반납한다. 입장권 TTL 이 남았다고 붙들고 있으면
        // 그만큼 뒷사람의 입장이 늦어진다. (추가 구매는 다시 줄을 서야 하지만,
        // 1인 한도가 수량을 통제하므로 한 번에 골라 담으면 된다.)
        waitingQueue.leave(eventId, userSeq);
    }

    /** 주문 전체 취소: 남은(취소되지 않은) 항목을 모두 취소한다. */
    @Transactional
    public void cancelOrder(Long userSeq, String orderNumber) {
        TicketingOrder order = findMyOrder(userSeq, orderNumber);
        cancel(order, order.activeItems());
    }

    /** 부분 취소: 지정한 항목만 취소. 좌석 AVAILABLE + 주문 금액·상태 + 결제 취소액. */
    @Transactional
    public void cancelItems(Long userSeq, String orderNumber, List<Long> itemSeqs) {
        if (itemSeqs == null || itemSeqs.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "취소할 좌석을 선택해 주세요.");
        }
        TicketingOrder order = findMyOrder(userSeq, orderNumber);
        Map<Long, TicketingItem> bySeq = new HashMap<>();
        for (TicketingItem item : order.getItems()) bySeq.put(item.getSeq(), item);
        List<TicketingItem> targets = new ArrayList<>();
        for (Long seq : new LinkedHashSet<>(itemSeqs)) {
            TicketingItem item = bySeq.get(seq);
            if (item == null) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "이 예매의 좌석이 아닙니다: " + seq);
            }
            targets.add(item);
        }
        cancel(order, targets);
    }

    private TicketingOrder findMyOrder(Long userSeq, String orderNumber) {
        return ticketingOrderRepository.findDetailByOrderNumber(orderNumber)
                .filter(o -> o.getUser().getSeq().equals(userSeq))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found"));
    }

    /**
     * 관객 취소: 정책·DB 취소 → 회차 좌석 되돌리기 → PG 환불(CancellationService) → 커밋 후 좌석맵 캐시 비우기.
     * PG 환불이 커밋 전 마지막 실패 가능 단계다. 그 뒤에 Redis 오류 등으로 롤백되면 환불만 되고 표는 살아 있게 된다.
     */
    private void cancel(TicketingOrder order, List<TicketingItem> targets) {
        LocalDateTime now = LocalDateTime.now();
        // 공연장 배치 변경으로 회차 좌석이 지워진 항목은 되돌릴 좌석이 없다.
        List<Long> seatSeqs = targets.stream()
                .filter(i -> i.getEventSeat() != null)
                .map(i -> i.getEventSeat().getSeq())
                .toList();
        cancellationService.cancel(order, targets, CancelReason.USER, now, () -> {
            if (!seatSeqs.isEmpty()) {
                long version = seatVersionGenerator.next(order.getEvent().getSeq());
                eventSeatRepository.updateStatusIfCurrent(seatSeqs, order.getEvent().getSeq(),
                        SeatStatus.SOLD, SeatStatus.AVAILABLE, version);
            }
        });
        evictAfterCommit(order.getEvent().getEventId());
    }

    /** 취소는 이미 커밋(환불 포함)됐으므로 캐시 삭제 실패로 응답을 에러로 바꾸지 않는다. */
    private void evictAfterCommit(String eventId) {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            evictQuietly(eventId);
            return;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                evictQuietly(eventId);
            }
        });
    }

    private void evictQuietly(String eventId) {
        try {
            snapshotCache.evict(eventId);
        } catch (RuntimeException e) {
            log.warn("취소 후 좌석맵 캐시 삭제 실패 eventId={}", eventId, e);
        }
    }

    private void enforceLimit(Long userSeq, String seriesId, int requested, boolean includeHeld) {
        int max = eventSeriesRepository.findBySeriesId(seriesId)
                .map(cloudsoswift.podoR.domain.event.entity.EventSeries::getMaxSeatsPerPerson)
                .filter(Objects::nonNull)
                .orElse(DEFAULT_MAX_SEATS_PER_PERSON);
        long paid = ticketingItemRepository.countPaidSeatsInSeries(userSeq, seriesId);
        int held = includeHeld ? seatHoldService.heldCountInSeries(userSeq, seriesId) : 0;
        if (paid + held + requested > max) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "이 공연은 1인 최대 " + max + "석까지 예매할 수 있습니다.");
        }
    }

    private Event findEvent(String eventId) {
        return eventRepository.findByEventIdAndDeletedDateIsNull(eventId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Event not found: " + eventId));
    }

    private String generateOrderNumber() {
        return LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyyMMdd"))
                + "-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
    }
}
