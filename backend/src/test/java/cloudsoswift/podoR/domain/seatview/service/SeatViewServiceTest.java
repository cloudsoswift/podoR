package cloudsoswift.podoR.domain.seatview.service;

import cloudsoswift.podoR.common.seat.SeatVersionGenerator;
import cloudsoswift.podoR.domain.event.entity.Event;
import cloudsoswift.podoR.domain.event.entity.EventGrade;
import cloudsoswift.podoR.domain.event.entity.EventSeat;
import cloudsoswift.podoR.domain.event.entity.SeatStatus;
import cloudsoswift.podoR.domain.event.repository.EventGradeRepository;
import cloudsoswift.podoR.domain.event.repository.EventRepository;
import cloudsoswift.podoR.domain.event.repository.EventSeatRepository;
import cloudsoswift.podoR.domain.queue.WaitingQueueService;
import cloudsoswift.podoR.domain.seat.entity.Seat;
import cloudsoswift.podoR.domain.seat.repository.SeatRepository;
import cloudsoswift.podoR.domain.seatview.cache.SeatViewSnapshotCache;
import cloudsoswift.podoR.domain.seatview.dto.SeatViewChangesResponse;
import cloudsoswift.podoR.domain.seatview.dto.SeatViewGradeDto;
import cloudsoswift.podoR.domain.seatview.dto.SeatViewResponse;
import cloudsoswift.podoR.domain.seatview.dto.SeatViewSeatDto;
import cloudsoswift.podoR.domain.ticketing.hold.SeatHoldService;
import cloudsoswift.podoR.domain.user.entity.User;
import cloudsoswift.podoR.domain.user.repository.UserRepository;
import cloudsoswift.podoR.domain.venue.entity.Venue;
import cloudsoswift.podoR.domain.venue.repository.VenueRepository;
import cloudsoswift.podoR.support.EntityFixtures;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;

@SpringBootTest
@Transactional
class SeatViewServiceTest {

    @Autowired SeatViewService service;
    @Autowired ObjectMapper objectMapper;

    @Autowired UserRepository userRepository;
    @Autowired VenueRepository venueRepository;
    @Autowired SeatRepository seatRepository;
    @Autowired EventRepository eventRepository;
    @Autowired EventSeatRepository eventSeatRepository;
    @Autowired EventGradeRepository eventGradeRepository;

    // 다른 @SpringBootTest 와 같은 목 구성(컨텍스트 캐시 공유)
    @MockitoBean SeatHoldService seatHoldService;
    @MockitoBean WaitingQueueService waitingQueue;
    @MockitoBean SeatVersionGenerator seatVersionGenerator;
    @MockitoBean SeatViewSnapshotCache snapshotCache;

    static final String EVENT_ID = "SV-EVT";
    Event event;
    EventSeat vipSeat;

    @BeforeEach
    void setUp() {
        when(snapshotCache.get(anyString())).thenReturn(Optional.empty());
        when(seatHoldService.heldAmong(any())).thenReturn(List.of());

        User user = userRepository.save(EntityFixtures.user("sv-user"));
        Venue venue = venueRepository.save(EntityFixtures.venue("sv-venue"));
        event = eventRepository.save(EntityFixtures.event(user, venue, EVENT_ID, "SV-S"));
        // 순서를 일부러 뒤집어 저장: 응답은 sort_order 순이어야 한다
        EventGrade r = eventGradeRepository.save(EventGrade.builder().event(event).name("R").price(110000)
                .color("#7c3aed").sortOrder(1).build());
        EventGrade vip = eventGradeRepository.save(EventGrade.builder().event(event).name("VIP").price(150000)
                .color("#e11d48").sortOrder(0).build());
        Seat s1 = seatRepository.save(EntityFixtures.seat(venue, "A", "1", 1));
        Seat s2 = seatRepository.save(EntityFixtures.seat(venue, "A", "1", 2));
        vipSeat = eventSeatRepository.save(EntityFixtures.eventSeat(vip, s1, SeatStatus.AVAILABLE, 1L));
        eventSeatRepository.save(EntityFixtures.eventSeat(r, s2, SeatStatus.AVAILABLE, 2L));
    }

    static final List<SeatViewGradeDto> EXPECTED = List.of(
            new SeatViewGradeDto("VIP", 150000, "#e11d48"),
            new SeatViewGradeDto("R", 110000, "#7c3aed"));

    @Test
    void 스냅샷에_등급목록을_sort_order_순으로_담는다() {
        assertThat(service.getSnapshot(EVENT_ID).grades()).containsExactlyElementsOf(EXPECTED);
    }

    @Test
    void 증분_응답에도_등급목록을_담는다() {
        SeatViewChangesResponse changes = service.getChanges(EVENT_ID, 1L, null);

        assertThat(changes.grades()).containsExactlyElementsOf(EXPECTED);
        assertThat(changes.seats()).hasSize(1);
    }

    @Test
    void 좌석_DTO의_등급과_가격은_등급표_값이다() {
        SeatViewSeatDto dto = service.getSnapshot(EVENT_ID).seats().stream()
                .filter(d -> d.eventSeatSeq().equals(vipSeat.getSeq())).findFirst().orElseThrow();

        assertThat(dto.grade()).isEqualTo("VIP");
        assertThat(dto.price()).isEqualTo(150000);
    }

    @Test
    void 캐시에_grades_없는_옛_스냅샷이_있어도_역직렬화된다() {
        String old = "{\"eventId\":\"" + EVENT_ID + "\",\"cursor\":2,\"layoutJson\":null,\"seats\":[],\"heldSeats\":[]}";

        SeatViewResponse parsed = objectMapper.readValue(old, SeatViewResponse.class);

        assertThat(parsed.grades()).isNull();
    }

    @Test
    void 옛_캐시_스냅샷이면_등급목록을_DB에서_채운다() {
        when(snapshotCache.get(EVENT_ID)).thenReturn(Optional.of(
                new SeatViewResponse(EVENT_ID, 2L, null, List.of(), List.of(), null)));

        assertThat(service.getSnapshot(EVENT_ID).grades()).containsExactlyElementsOf(EXPECTED);
    }
}
