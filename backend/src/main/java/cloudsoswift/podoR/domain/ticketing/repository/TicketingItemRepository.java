package cloudsoswift.podoR.domain.ticketing.repository;

import cloudsoswift.podoR.domain.ticketing.entity.TicketingItem;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;

public interface TicketingItemRepository extends JpaRepository<TicketingItem, Long> {

    // 사용자가 특정 시리즈에서 이미 결제(PAID)한 좌석 수 — 1인 최대 좌석수 한도 집계.
    // 부분 취소가 있으므로 주문이 아니라 항목 상태로 센다. 회차는 주문 → 회차로 조인한다
    // (공연장 배치 변경으로 회차 좌석 연결이 끊긴 항목도 세기 위해).
    @Query("SELECT COUNT(ti) FROM TicketingItem ti " +
           "JOIN ti.ticketingOrder o JOIN o.event e " +
           "WHERE o.user.seq = :userSeq AND ti.status = 'PAID' AND e.seriesId = :seriesId")
    long countPaidSeatsInSeries(@Param("userSeq") Long userSeq, @Param("seriesId") String seriesId);

    // 관람 자격: 그 회차에 취소되지 않은 좌석이 하나라도 있는지(부분 취소 후 남은 좌석 포함).
    @Query("SELECT COUNT(ti) > 0 FROM TicketingItem ti JOIN ti.ticketingOrder o " +
           "WHERE o.user.seq = :userSeq AND o.event.seq = :eventSeq AND ti.status = 'PAID'")
    boolean existsPaidItem(@Param("userSeq") Long userSeq, @Param("eventSeq") Long eventSeq);

    // 공연 상세의 "관람하기" 버튼: 이 시리즈에서 내가 볼 수 있는 회차
    @Query("SELECT DISTINCT e.eventId FROM TicketingItem ti JOIN ti.ticketingOrder o JOIN o.event e " +
           "WHERE o.user.seq = :userSeq AND e.seriesId = :seriesId AND ti.status = 'PAID'")
    List<String> findWatchableEventIds(@Param("userSeq") Long userSeq, @Param("seriesId") String seriesId);

    // 좌석맵 저장 시 정리할 회차 좌석을 참조하는 항목(취소된 것 포함). 주문·회차·예매자·결제를 함께 읽는다.
    @Query("SELECT ti FROM TicketingItem ti " +
           "JOIN FETCH ti.ticketingOrder o JOIN FETCH o.event JOIN FETCH o.user LEFT JOIN FETCH o.payment " +
           "WHERE ti.eventSeat.seq IN :eventSeatSeqs")
    List<TicketingItem> findAllByEventSeatSeqIn(@Param("eventSeatSeqs") Collection<Long> eventSeatSeqs);

    // 좌석 배치 저장 시 지울 회차 좌석 중 유효한 예매(결제 완료·결제 대기)가 있는 좌석.
    @Query("SELECT DISTINCT ti.eventSeat.seq FROM TicketingItem ti " +
           "WHERE ti.eventSeat.seq IN :eventSeatSeqs AND ti.status IN ('PAID', 'PENDING')")
    List<Long> findBookedEventSeatSeqs(@Param("eventSeatSeqs") Collection<Long> eventSeatSeqs);

    // 좌석맵·좌석 배치 저장 시 회차 좌석 연결 끊기. FK 컬럼만 바꾼다 — 엔티티로 끊고 flush 하면 모든 컬럼을 읽은 시점 값으로
    // 덮어써, 그사이 다른 트랜잭션(방치 만료 등)이 바꾼 상태가 되돌아간다.
    // 영속성 컨텍스트는 비우지 않는다(이후 좌석 엔티티 변경이 남아 있다). 메모리의 항목은 이후 수정하지 않는다.
    @Modifying(flushAutomatically = true)
    @Query("UPDATE TicketingItem ti SET ti.eventSeat = null WHERE ti.eventSeat.seq IN :eventSeatSeqs")
    int detachEventSeats(@Param("eventSeatSeqs") Collection<Long> eventSeatSeqs);

    // 방치 만료: 주문이 orderStatus 인(그 사이 확정되지 않은) 항목만 from → to.
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("UPDATE TicketingItem ti SET ti.status = :to WHERE ti.status = :from AND ti.ticketingOrder.seq IN " +
           "(SELECT o.seq FROM TicketingOrder o WHERE o.seq IN :orderSeqs AND o.status = :orderStatus)")
    int updateStatusByOrderSeqs(@Param("orderSeqs") Collection<Long> orderSeqs, @Param("orderStatus") String orderStatus,
                                @Param("from") String from, @Param("to") String to);
}
