package cloudsoswift.podoR.domain.seatview.dto;

import cloudsoswift.podoR.domain.event.entity.EventGrade;

/** 좌석 현황 화면의 등급 범례·색칠용: 이름, 가격, 색(#rrggbb). */
public record SeatViewGradeDto(String name, Integer price, String color) {

    public static SeatViewGradeDto from(EventGrade g) {
        return new SeatViewGradeDto(g.getName(), g.getPrice(), g.getColor());
    }
}
