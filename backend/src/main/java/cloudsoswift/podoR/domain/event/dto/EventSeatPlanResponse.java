package cloudsoswift.podoR.domain.event.dto;

import lombok.AllArgsConstructor;
import lombok.Getter;

import java.util.List;

/** 재편집 복원용: 등급표(표시 순서, seq 포함)와 현재 판매 좌석별 등급. */
@Getter
@AllArgsConstructor
public class EventSeatPlanResponse {
    private final List<EventSeatPlanRequest.GradeItem> grades;
    private final List<EventSeatPlanRequest.PlanSeat> seats;
}
