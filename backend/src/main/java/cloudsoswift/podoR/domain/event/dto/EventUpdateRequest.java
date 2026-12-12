package cloudsoswift.podoR.domain.event.dto;

import lombok.Getter;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

@Getter
@NoArgsConstructor
public class EventUpdateRequest {
    private String title;
    private String content;
    private String eventType;
    private LocalDateTime eventDate;
    private LocalDateTime ticketingDate;
    private LocalDateTime ticketingCloseDate; // 예매 마감
    private LocalDateTime refundCloseDate;    // 관객 취소 마감
    private Long venueSeq;
}
