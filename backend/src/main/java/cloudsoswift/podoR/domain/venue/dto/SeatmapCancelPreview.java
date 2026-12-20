package cloudsoswift.podoR.domain.venue.dto;

import cloudsoswift.podoR.domain.ticketing.entity.TicketingItem;
import lombok.Getter;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 좌석맵 저장으로 취소될 예매 미리보기(409 본문).
 * 관리자가 확인한 cancelItemSeqs 를 confirmedCancelItemSeqs 로 다시 보내야 저장된다.
 */
@Getter
public class SeatmapCancelPreview {
    public static final String CODE = "SEATMAP_CANCEL_CONFIRM_REQUIRED";

    private final String code = CODE;
    private final int cancelSeatCount;
    private final int cancelOrderCount;
    // 취소될 예매 항목 ID(오름차순). 확인 요청에 그대로 돌려보낸다.
    private final List<Long> cancelItemSeqs;
    private final List<EventItem> events;

    public SeatmapCancelPreview(int cancelSeatCount, int cancelOrderCount, List<Long> cancelItemSeqs,
                                List<EventItem> events) {
        this.cancelSeatCount = cancelSeatCount;
        this.cancelOrderCount = cancelOrderCount;
        this.cancelItemSeqs = cancelItemSeqs;
        this.events = events;
    }

    @Getter
    public static class EventItem {
        private final String eventId;
        private final String title;
        private final LocalDateTime eventDate;
        private final int seatCount;
        private final List<OrderItem> orders;

        public EventItem(String eventId, String title, LocalDateTime eventDate, int seatCount,
                         List<OrderItem> orders) {
            this.eventId = eventId;
            this.title = title;
            this.eventDate = eventDate;
            this.seatCount = seatCount;
            this.orders = orders;
        }
    }

    /** 주문 하나에서 취소될 좌석들(주문의 나머지 좌석은 담지 않는다). */
    @Getter
    public static class OrderItem {
        private final String orderNumber;
        private final String nickname;
        private final List<SeatItem> seats;

        public OrderItem(String orderNumber, String nickname, List<SeatItem> seats) {
            this.orderNumber = orderNumber;
            this.nickname = nickname;
            this.seats = seats;
        }
    }

    /** 취소될 예매 항목. 좌석 정보·가격은 예매 시점 값. */
    @Getter
    public static class SeatItem {
        private final Long itemSeq;
        private final String section;
        private final String rowNumber;
        private final Integer seatNumber;
        private final String grade;
        private final Integer price;

        public SeatItem(Long itemSeq, String section, String rowNumber, Integer seatNumber, String grade,
                        Integer price) {
            this.itemSeq = itemSeq;
            this.section = section;
            this.rowNumber = rowNumber;
            this.seatNumber = seatNumber;
            this.grade = grade;
            this.price = price;
        }

        public static SeatItem from(TicketingItem i) {
            return new SeatItem(i.getSeq(), i.getSection(), i.getRowNumber(), i.getSeatNumber(), i.getSeatGrade(),
                    i.getPrice());
        }
    }
}
