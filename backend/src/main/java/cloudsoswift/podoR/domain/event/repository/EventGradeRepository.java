package cloudsoswift.podoR.domain.event.repository;

import cloudsoswift.podoR.domain.event.entity.EventGrade;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface EventGradeRepository extends JpaRepository<EventGrade, Long> {

    List<EventGrade> findAllByEventSeqOrderBySortOrderAsc(Long eventSeq);
}
