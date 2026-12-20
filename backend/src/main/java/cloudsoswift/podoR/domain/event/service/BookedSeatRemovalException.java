package cloudsoswift.podoR.domain.event.service;

import cloudsoswift.podoR.domain.event.dto.SeatKey;
import lombok.Getter;

import java.util.List;

/** 좌석 배치 저장이 유효한 예매(결제 완료·결제 대기)가 있는 좌석을 미판매로 바꾸려 할 때. 아무것도 저장하지 않는다. */
@Getter
public class BookedSeatRemovalException extends RuntimeException {

    private final List<SeatKey> seats;

    public BookedSeatRemovalException(List<SeatKey> seats) {
        super("예매된 좌석 " + seats.size() + "석은 미판매로 바꿀 수 없습니다.");
        this.seats = seats;
    }
}
