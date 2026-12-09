package cloudsoswift.podoR.domain.event.dto;

import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * 좌석 플랜 저장 요청(조회 응답도 같은 모양).
 * 좌석 단위가 정답이다 — 서버는 "섹션 기본 등급"을 따로 갖지 않는다(섹션 칠하기는 플래너 화면의 편의 기능).
 */
@Getter
@NoArgsConstructor
@AllArgsConstructor
public class EventSeatPlanRequest {
    private List<GradeItem> grades; // 등급표. 배열 순서 = 표시 순서
    private List<PlanSeat> seats;   // 판매할 좌석만

    @Getter
    @NoArgsConstructor
    @AllArgsConstructor
    public static class GradeItem {
        private Long seq;      // 기존 등급이면 그 seq(이름 변경 포함 수정), 새 등급이면 null
        private String name;
        private Integer price;
        private String color;  // #rrggbb
    }

    /** 좌석 키(섹션 이름, 줄 이름, 번호) + 등급 이름. */
    @Getter
    @NoArgsConstructor
    @AllArgsConstructor
    public static class PlanSeat {
        private String section;
        private String rowNumber;
        private Integer seatNumber;
        private String grade;
    }
}
