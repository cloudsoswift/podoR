package cloudsoswift.podoR.domain.event.entity;

import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;

import static org.assertj.core.api.Assertions.assertThat;

class EventTest {

    static final LocalDateTime SHOW = LocalDateTime.of(2026, 12, 24, 19, 0);
    static final LocalDateTime CLOSE = LocalDateTime.of(2026, 12, 24, 18, 0);

    private Event event() {
        return Event.builder().eventDate(SHOW).ticketingDate(SHOW.minusDays(10))
                .ticketingCloseDate(CLOSE).refundCloseDate(CLOSE).build();
    }

    @Test
    void isTicketingClosed_정각이면_true() {
        assertThat(event().isTicketingClosed(CLOSE)).isTrue();
    }

    @Test
    void isTicketingClosed_1분_전이면_false() {
        assertThat(event().isTicketingClosed(CLOSE.minusMinutes(1))).isFalse();
    }

    @Test
    void 마감_값이_없으면_공연_30분_전으로_채운다() {
        Event e = Event.builder().eventDate(SHOW).ticketingDate(SHOW.minusDays(10)).build();
        assertThat(e.getTicketingCloseDate()).isEqualTo(SHOW.minusMinutes(30));
        assertThat(e.getRefundCloseDate()).isEqualTo(SHOW.minusMinutes(30));
    }
}
