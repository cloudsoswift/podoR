package cloudsoswift.podoR.domain.seatview.dto;

import java.util.List;

/** 증분 응답 + 현재 선점 좌석(heldSeats). */
public record SeatViewChangesResponse(
        long cursor,
        List<SeatViewSeatDto> seats,
        List<Long> heldSeats,
        List<SeatViewGradeDto> grades // 등급표(sort_order 순). 가격·색이 바뀌어도 폴링으로 따라오게 매번 담는다
) {
}
