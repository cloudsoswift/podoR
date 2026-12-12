package cloudsoswift.podoR.domain.event.service;

import cloudsoswift.podoR.domain.event.cache.EventTicketingDateCache;
import cloudsoswift.podoR.domain.event.dto.EventCreateRequest;
import cloudsoswift.podoR.domain.event.dto.EventResponse;
import cloudsoswift.podoR.domain.event.dto.EventUpdateRequest;
import cloudsoswift.podoR.domain.event.entity.Event;
import cloudsoswift.podoR.domain.event.repository.EventRepository;
import cloudsoswift.podoR.domain.event.repository.EventSeriesRepository;
import cloudsoswift.podoR.domain.user.entity.User;
import cloudsoswift.podoR.domain.user.service.UserService;
import cloudsoswift.podoR.domain.venue.entity.Venue;
import cloudsoswift.podoR.domain.venue.repository.VenueRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/**
 * 티켓팅 오픈 시각 캐시의 무효화 지점을 고정한다.
 *
 * 대기열 폴링은 `ticketingDate`를 캐시에서 읽으므로, 이벤트가 바뀌거나 삭제될 때
 * 캐시를 비우지 않으면 TTL(5분) 동안 이전 오픈 시각으로 판정하게 됨.
 */
@ExtendWith(MockitoExtension.class)
class EventServiceTest {

    @Mock EventRepository eventRepository;
    @Mock VenueRepository venueRepository;
    @Mock UserService userService;
    @Mock EventSeriesRepository eventSeriesRepository;
    @Mock EventTicketingDateCache ticketingDateCache;

    @InjectMocks EventService service;

    static final String EVENT_ID = "EVT1";

    @Test
    void 이벤트를_수정하면_오픈시각_캐시를_비운다() {
        Event event = mock(Event.class);
        Venue venue = mock(Venue.class);
        // EventResponse가 venue, host를 타고 들어가므로 해당 객체들도 모킹함
        lenient().when(event.getVenue()).thenReturn(venue);
        lenient().when(event.getHost()).thenReturn(mock(cloudsoswift.podoR.domain.user.entity.User.class));
        when(eventRepository.findByEventIdAndDeletedDateIsNull(EVENT_ID)).thenReturn(Optional.of(event));
        // soft-deleted 공연장을 걸러내는 조회 호출
        when(venueRepository.findBySeqAndDeletedAtIsNull(1L)).thenReturn(Optional.of(venue));

        // EventUpdateRequest: Setter가 없는 Jackson 전용 DTO이므로 목으로 대체.
        // (Event도 Mock이라, 전달되는 값 자체는 이 테스트의 관심사가 아님)
        EventUpdateRequest request = mock(EventUpdateRequest.class);
        when(request.getVenueSeq()).thenReturn(1L);
        when(request.getEventDate()).thenReturn(LocalDateTime.of(2026, 10, 1, 19, 0));
        when(request.getTicketingDate()).thenReturn(LocalDateTime.of(2026, 9, 20, 20, 0));
        when(request.getTicketingCloseDate()).thenReturn(LocalDateTime.of(2026, 10, 1, 18, 30));
        when(request.getRefundCloseDate()).thenReturn(LocalDateTime.of(2026, 10, 1, 18, 30));

        service.update(EVENT_ID, request);

        verify(ticketingDateCache).evict(EVENT_ID);
    }

    @Test
    void 이벤트를_삭제하면_오픈시각_캐시를_비운다() {
        Event event = mock(Event.class);
        when(eventRepository.findByEventIdAndDeletedDateIsNull(EVENT_ID)).thenReturn(Optional.of(event));

        service.delete(EVENT_ID);

        verify(event).softDelete();
        verify(ticketingDateCache).evict(EVENT_ID);
    }

    // ── 예매 마감·취소 마감 검증 ──
    static final LocalDateTime SHOW = LocalDateTime.of(2026, 12, 24, 19, 0);
    static final LocalDateTime OPEN = LocalDateTime.of(2026, 12, 1, 20, 0);

    private EventCreateRequest createRequest(LocalDateTime ticketingClose, LocalDateTime refundClose) {
        EventCreateRequest r = mock(EventCreateRequest.class);
        lenient().when(r.getTitle()).thenReturn("t");
        lenient().when(r.getEventType()).thenReturn("C");
        lenient().when(r.getVenueSeq()).thenReturn(1L);
        lenient().when(r.getEventDate()).thenReturn(SHOW);
        lenient().when(r.getTicketingDate()).thenReturn(OPEN);
        lenient().when(r.getTicketingCloseDate()).thenReturn(ticketingClose);
        lenient().when(r.getRefundCloseDate()).thenReturn(refundClose);
        return r;
    }

    private void stubCreateDeps() {
        lenient().when(userService.findBySeq(1L)).thenReturn(mock(User.class));
        lenient().when(venueRepository.findBySeqAndDeletedAtIsNull(1L)).thenReturn(Optional.of(mock(Venue.class)));
        lenient().when(eventRepository.save(any(Event.class))).thenAnswer(inv -> inv.getArgument(0));
    }

    private static void assertBadRequest(Runnable call, String reason) {
        assertThatThrownBy(call::run)
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(e -> {
                    ResponseStatusException ex = (ResponseStatusException) e;
                    assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
                    assertThat(ex.getReason()).isEqualTo(reason);
                });
    }

    @Test
    void 생성시_두_마감이_없으면_400() {
        stubCreateDeps();
        assertBadRequest(() -> service.create(1L, createRequest(null, SHOW.minusHours(1))),
                "예매 마감·취소 마감 시각은 필수입니다.");
        assertBadRequest(() -> service.create(1L, createRequest(SHOW.minusHours(1), null)),
                "예매 마감·취소 마감 시각은 필수입니다.");
    }

    @Test
    void 예매_마감이_오픈보다_늦지_않으면_400() {
        stubCreateDeps();
        assertBadRequest(() -> service.create(1L, createRequest(OPEN, SHOW.minusHours(1))),
                "예매 마감은 예매 오픈보다 뒤여야 합니다.");
    }

    @Test
    void 예매_마감은_공연_시작_이후도_허용() {
        stubCreateDeps();
        EventResponse res = service.create(1L, createRequest(SHOW.plusHours(1), SHOW.minusHours(1)));
        assertThat(res.getTicketingCloseDate()).isEqualTo(SHOW.plusHours(1));
        assertThat(res.getRefundCloseDate()).isEqualTo(SHOW.minusHours(1));
    }

    @Test
    void 취소_마감이_공연_시작보다_앞서지_않으면_400() {
        stubCreateDeps();
        assertBadRequest(() -> service.create(1L, createRequest(SHOW.minusMinutes(30), SHOW)),
                "취소 마감은 공연 시작보다 앞서야 합니다.");
        assertBadRequest(() -> service.create(1L, createRequest(SHOW.minusMinutes(30), SHOW.plusMinutes(1))),
                "취소 마감은 공연 시작보다 앞서야 합니다.");
    }

    @Test
    void 취소_마감은_예매_마감보다_앞서도_된다() {
        stubCreateDeps();
        LocalDateTime refundClose = LocalDateTime.of(2026, 12, 23, 23, 59);
        LocalDateTime ticketingClose = LocalDateTime.of(2026, 12, 24, 18, 30);
        EventResponse res = service.create(1L, createRequest(ticketingClose, refundClose));
        assertThat(res.getRefundCloseDate()).isEqualTo(refundClose);
        assertThat(res.getTicketingCloseDate()).isEqualTo(ticketingClose);
    }

    @Test
    void 수정시에도_같은_검증() {
        Event event = mock(Event.class);
        lenient().when(eventRepository.findByEventIdAndDeletedDateIsNull(EVENT_ID)).thenReturn(Optional.of(event));
        lenient().when(venueRepository.findBySeqAndDeletedAtIsNull(1L)).thenReturn(Optional.of(mock(Venue.class)));

        EventUpdateRequest nullClose = mock(EventUpdateRequest.class);
        lenient().when(nullClose.getVenueSeq()).thenReturn(1L);
        lenient().when(nullClose.getEventDate()).thenReturn(SHOW);
        lenient().when(nullClose.getTicketingDate()).thenReturn(OPEN);
        lenient().when(nullClose.getRefundCloseDate()).thenReturn(SHOW.minusHours(1));
        assertBadRequest(() -> service.update(EVENT_ID, nullClose), "예매 마감·취소 마감 시각은 필수입니다.");

        EventUpdateRequest refundAtShow = mock(EventUpdateRequest.class);
        lenient().when(refundAtShow.getVenueSeq()).thenReturn(1L);
        lenient().when(refundAtShow.getEventDate()).thenReturn(SHOW);
        lenient().when(refundAtShow.getTicketingDate()).thenReturn(OPEN);
        lenient().when(refundAtShow.getTicketingCloseDate()).thenReturn(SHOW.minusMinutes(30));
        lenient().when(refundAtShow.getRefundCloseDate()).thenReturn(SHOW);
        assertBadRequest(() -> service.update(EVENT_ID, refundAtShow), "취소 마감은 공연 시작보다 앞서야 합니다.");

        verify(event, never()).update(any(), any(), any(), any(), any(), any(), any(), any());
    }
}
