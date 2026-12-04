package cloudsoswift.podoR.domain.ticketing.compensation;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface PaymentCompensationRepository extends JpaRepository<PaymentCompensation, Long> {

    boolean existsByOrderNumber(String orderNumber);

    @Query("select c.seq from PaymentCompensation c where c.status = :status order by c.seq")
    List<Long> findSeqsByStatus(@Param("status") String status);

    Page<PaymentCompensation> findByStatus(String status, Pageable pageable);
}
