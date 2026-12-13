package cloudsoswift.podoR.domain.event.service;

import cloudsoswift.podoR.domain.event.cache.EventTicketingDateCache;
import cloudsoswift.podoR.domain.event.dto.EventSeriesResponse;
import cloudsoswift.podoR.domain.event.dto.EventCreateRequest;
import cloudsoswift.podoR.domain.event.dto.EventResponse;
import cloudsoswift.podoR.domain.event.dto.EventUpdateRequest;
import cloudsoswift.podoR.domain.event.entity.Event;
import cloudsoswift.podoR.domain.event.entity.EventSeries;
import cloudsoswift.podoR.domain.event.repository.EventRepository;
import cloudsoswift.podoR.domain.event.repository.EventSeriesRepository;
import cloudsoswift.podoR.domain.stream.entity.StreamStatus;
import cloudsoswift.podoR.domain.user.entity.User;
import cloudsoswift.podoR.domain.user.service.UserService;
import cloudsoswift.podoR.domain.venue.entity.Venue;
import cloudsoswift.podoR.domain.venue.repository.VenueRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.util.UUID;

@Service
@Transactional(readOnly = true)
@RequiredArgsConstructor
public class EventService {

    private final EventRepository eventRepository;
    private final VenueRepository venueRepository;
    private final UserService userService;
    private final EventSeriesRepository eventSeriesRepository;
    private final EventTicketingDateCache ticketingDateCache;

    private static final int DEFAULT_MAX_SEATS_PER_PERSON = 4;

    public Page<EventResponse> getList(String keyword, Pageable pageable) {
        String kw = (keyword != null && !keyword.isBlank()) ? keyword.trim() : null;
        Page<Event> events = (kw == null)
                ? eventRepository.findAllByDeletedDateIsNull(pageable)
                : eventRepository.searchActiveEvents(kw, pageable);
        return events.map(EventResponse::new);
    }

    public EventResponse getOne(String eventId) {
        Event event = findActiveEvent(eventId);
        EventResponse response = new EventResponse(event);
        eventSeriesRepository.findBySeriesId(event.getSeriesId())
                .ifPresent(s -> response.setMaxSeatsPerPerson(s.getMaxSeatsPerPerson()));
        return response;
    }

    public Page<EventSeriesResponse> getEventSeries(Pageable pageable) {
        return eventRepository.findEventSeries(pageable);
    }

    public java.util.List<EventResponse> getSessions(String seriesId) {
        return eventRepository.findAllBySeriesIdAndDeletedDateIsNullOrderByEventDateAsc(seriesId)
                .stream().map(EventResponse::new).toList();
    }

    @Transactional
    public EventResponse create(Long userSeq, EventCreateRequest request) {
        validateDates(request.getEventDate(), request.getTicketingDate(),
                request.getTicketingCloseDate(), request.getRefundCloseDate());
        User host = userService.findBySeq(userSeq);
        Venue venue = findVenue(request.getVenueSeq());
        Event event = Event.builder()
                .host(host)
                .eventId(UUID.randomUUID().toString())
                .seriesId(UUID.randomUUID().toString())
                .title(request.getTitle())
                .content(request.getContent())
                .eventType(request.getEventType())
                .eventDate(request.getEventDate())
                .ticketingDate(request.getTicketingDate())
                .ticketingCloseDate(request.getTicketingCloseDate())
                .refundCloseDate(request.getRefundCloseDate())
                .streamStatus(StreamStatus.SCHEDULED)
                .venue(venue)
                .build();
        Event saved = eventRepository.save(event);
        int max = (request.getMaxSeatsPerPerson() != null && request.getMaxSeatsPerPerson() > 0)
                ? request.getMaxSeatsPerPerson() : DEFAULT_MAX_SEATS_PER_PERSON;
        eventSeriesRepository.save(EventSeries.builder()
                .seriesId(saved.getSeriesId())
                .maxSeatsPerPerson(max)
                .build());
        return new EventResponse(saved);
    }

    @Transactional
    public EventResponse update(String eventId, EventUpdateRequest request) {
        Event event = findActiveEvent(eventId);
        validateDates(request.getEventDate(), request.getTicketingDate(),
                request.getTicketingCloseDate(), request.getRefundCloseDate());
        Venue venue = findVenue(request.getVenueSeq());
        event.update(request.getTitle(), request.getContent(), request.getEventType(),
                request.getEventDate(), request.getTicketingDate(),
                request.getTicketingCloseDate(), request.getRefundCloseDate(), venue);
        // 대기열 폴링이 티켓팅 시각을 캐시에서 읽으므로, 바뀌었으면 즉시 비운다(안 비우면 TTL 만큼 옛 값).
        ticketingDateCache.evict(eventId);
        return new EventResponse(event);
    }

    @Transactional
    public void delete(String eventId) {
        findActiveEvent(eventId).softDelete();
        ticketingDateCache.evict(eventId);
    }

    /**
     * 예매 오픈 < 예매 마감(공연 시작 이후 허용), 관객 취소 마감 < 공연 시작.
     * 예매 마감과 취소 마감의 앞뒤는 정하지 않는다(전날 취소 마감·당일 예매 마감 등).
     */
    private void validateDates(LocalDateTime eventDate, LocalDateTime ticketingDate,
                               LocalDateTime ticketingCloseDate, LocalDateTime refundCloseDate) {
        if (ticketingCloseDate == null || refundCloseDate == null) {
            throw badRequest("예매 마감·취소 마감 시각은 필수입니다.");
        }
        if (ticketingDate != null && !ticketingCloseDate.isAfter(ticketingDate)) {
            throw badRequest("예매 마감은 예매 오픈보다 뒤여야 합니다.");
        }
        if (eventDate != null && !refundCloseDate.isBefore(eventDate)) {
            throw badRequest("취소 마감은 공연 시작보다 앞서야 합니다.");
        }
    }

    private static ResponseStatusException badRequest(String reason) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, reason);
    }

    private Event findActiveEvent(String eventId) {
        return eventRepository.findByEventIdAndDeletedDateIsNull(eventId)
                .orElseThrow(() -> new RuntimeException("Event not found: " + eventId));
    }

    private Venue findVenue(Long venueSeq) {
        // soft-deleted 공연장은 이벤트에 연결할 수 없도록 활성 Venue 만 조회
        return venueRepository.findBySeqAndDeletedAtIsNull(venueSeq)
                .orElseThrow(() -> new RuntimeException("Venue not found: " + venueSeq));
    }
}
