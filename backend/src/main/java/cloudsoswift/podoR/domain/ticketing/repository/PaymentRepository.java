package cloudsoswift.podoR.domain.ticketing.repository;

import cloudsoswift.podoR.domain.ticketing.entity.Payment;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.Optional;

public interface PaymentRepository extends JpaRepository<Payment, Long> {
    Optional<Payment> findByTicketingOrder_Seq(Long orderSeq);

    // 방치 만료: 주문이 orderStatus 인(그 사이 확정되지 않은) 결제만 from → to.
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("UPDATE Payment p SET p.status = :to WHERE p.status = :from AND p.ticketingOrder.seq IN " +
           "(SELECT o.seq FROM TicketingOrder o WHERE o.seq IN :orderSeqs AND o.status = :orderStatus)")
    int updateStatusByOrderSeqs(@Param("orderSeqs") Collection<Long> orderSeqs, @Param("orderStatus") String orderStatus,
                                @Param("from") String from, @Param("to") String to);
}
