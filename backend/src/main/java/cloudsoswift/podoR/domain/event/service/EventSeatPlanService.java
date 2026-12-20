package cloudsoswift.podoR.domain.event.service;

import cloudsoswift.podoR.common.seat.SeatVersionGenerator;
import cloudsoswift.podoR.domain.event.dto.EventSeatPlanRequest;
import cloudsoswift.podoR.domain.event.dto.EventSeatPlanRequest.GradeItem;
import cloudsoswift.podoR.domain.event.dto.EventSeatPlanRequest.PlanSeat;
import cloudsoswift.podoR.domain.event.dto.EventSeatPlanResponse;
import cloudsoswift.podoR.domain.event.dto.SeatKey;
import cloudsoswift.podoR.domain.event.entity.Event;
import cloudsoswift.podoR.domain.event.entity.EventGrade;
import cloudsoswift.podoR.domain.event.entity.EventSeat;
import cloudsoswift.podoR.domain.event.entity.SeatStatus;
import cloudsoswift.podoR.domain.event.repository.EventGradeRepository;
import cloudsoswift.podoR.domain.event.repository.EventRepository;
import cloudsoswift.podoR.domain.event.repository.EventSeatRepository;
import cloudsoswift.podoR.domain.seat.entity.Seat;
import cloudsoswift.podoR.domain.seat.repository.SeatRepository;
import cloudsoswift.podoR.domain.seatview.cache.SeatViewSnapshotCache;
import cloudsoswift.podoR.domain.ticketing.repository.TicketingItemRepository;
import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * 공연 좌석 플랜(등급표 + 판매 좌석별 등급)을 기존 EventGrade·EventSeat 와 diff 로 반영한다.
 * - 목표 좌석 = 요청 좌석 중 공연장에 있고 사용 가능한 좌석
 * - 생성/삭제/등급 변경 좌석과, 가격·이름이 바뀐 등급의 좌석만 change_version 을 새로 발급
 *   (좌석 응답에 등급 이름·가격이 실리므로, 증분 피드가 바뀐 값을 전하도록)
 */
@Service
@Transactional(readOnly = true)
@RequiredArgsConstructor
public class EventSeatPlanService {

    private static final int MAX_GRADE_NAME = 10;
    private static final Pattern COLOR = Pattern.compile("^#[0-9a-fA-F]{6}$");

    private final EventRepository eventRepository;
    private final EventSeatRepository eventSeatRepository;
    private final EventGradeRepository eventGradeRepository;
    private final SeatRepository seatRepository;
    private final TicketingItemRepository ticketingItemRepository;
    private final SeatVersionGenerator versionGenerator;
    private final SeatViewSnapshotCache seatViewSnapshotCache;
    private final EntityManager entityManager;

    /** 재편집용: 등급표(표시 순서)와 현재 판매 좌석. */
    public EventSeatPlanResponse getPlan(String eventId) {
        Event event = findEvent(eventId);
        List<GradeItem> grades = eventGradeRepository.findAllByEventSeqOrderBySortOrderAsc(event.getSeq()).stream()
                .map(g -> new GradeItem(g.getSeq(), g.getName(), g.getPrice(), g.getColor()))
                .toList();
        List<PlanSeat> seats = eventSeatRepository.findAllByEventSeqWithSeat(event.getSeq()).stream()
                .map(es -> new PlanSeat(es.getSeat().getSection(), es.getSeat().getRowNumber(),
                        es.getSeat().getSeatNumber(), es.getSeatGrade()))
                .toList();
        return new EventSeatPlanResponse(grades, seats);
    }

    /**
     * 좌석 플랜 저장: 목표에서 빠진 좌석 삭제 → 등급 upsert → 좌석 생성·등급 변경 → 안 쓰는 등급 삭제 → 스냅샷 캐시 무효화.
     * 유효한 예매가 있는 좌석이 빠지면 {@link BookedSeatRemovalException} 으로 아무것도 바꾸지 않는다.
     */
    @Transactional
    public void savePlan(String eventId, EventSeatPlanRequest req) {
        Event event = findEvent(eventId);
        List<GradeItem> items = req.getGrades() != null ? req.getGrades() : List.of();
        List<PlanSeat> planSeats = req.getSeats() != null ? req.getSeats() : List.of();

        List<EventGrade> existing = eventGradeRepository.findAllByEventSeqOrderBySortOrderAsc(event.getSeq());
        Map<Long, EventGrade> existingBySeq = new HashMap<>();
        for (EventGrade g : existing) existingBySeq.put(g.getSeq(), g);
        validate(items, planSeats, existingBySeq);

        // 1) 좌석 diff. 목표 좌석 = 요청 좌석 중 공연장에 있고 사용 가능한 좌석
        Map<SeatKey, String> gradeOfKey = new HashMap<>();
        for (PlanSeat ps : planSeats) {
            gradeOfKey.put(new SeatKey(ps.getSection(), ps.getRowNumber(), ps.getSeatNumber()), ps.getGrade().trim());
        }
        Map<Long, Seat> targetBySeatSeq = new LinkedHashMap<>();
        Map<Long, String> targetGradeName = new HashMap<>();
        for (Seat seat : seatRepository.findByVenueSeq(event.getVenue().getSeq())) {
            if (Boolean.FALSE.equals(seat.getIsAvailable())) continue;
            String grade = gradeOfKey.get(keyOf(seat));
            if (grade == null) continue;
            targetBySeatSeq.put(seat.getSeq(), seat);
            targetGradeName.put(seat.getSeq(), grade);
        }
        List<EventSeat> current = eventSeatRepository.findAllByEventSeqWithSeat(event.getSeq());
        Map<Long, EventSeat> currentBySeatSeq = new HashMap<>();
        for (EventSeat es : current) currentBySeatSeq.put(es.getSeat().getSeq(), es);

        // 막힐 수 있는 일이므로 다른 값을 바꾸기 전에 먼저 한다.
        removeSeats(current.stream().filter(es -> !targetBySeatSeq.containsKey(es.getSeat().getSeq())).toList());

        // 2) 등급 upsert. 이름이 바뀌는 기존 등급은 먼저 임시 이름으로 비켜 둔다(A↔B 맞바꿈이 유일 제약에 걸리지 않게).
        Set<Long> shownChanged = new HashSet<>(); // 가격이나 이름이 바뀐 등급(좌석 응답 값이 달라짐)
        boolean renamed = false;
        for (GradeItem item : items) {
            if (item.getSeq() == null) continue;
            EventGrade g = existingBySeq.get(item.getSeq());
            if (!g.getName().equals(item.getName().trim())) {
                shownChanged.add(g.getSeq());
                park(g);
                renamed = true;
            }
        }
        if (renamed) entityManager.flush();

        Map<String, EventGrade> gradeByName = new HashMap<>();
        Set<Long> kept = new HashSet<>();
        for (int i = 0; i < items.size(); i++) {
            GradeItem item = items.get(i);
            String name = item.getName().trim();
            EventGrade g;
            if (item.getSeq() == null) {
                g = eventGradeRepository.save(EventGrade.builder().event(event).name(name)
                        .price(item.getPrice()).color(item.getColor()).sortOrder(i).build());
            } else {
                g = existingBySeq.get(item.getSeq());
                if (!g.getPrice().equals(item.getPrice())) shownChanged.add(g.getSeq());
                g.update(name, item.getPrice(), item.getColor(), i);
                kept.add(g.getSeq());
            }
            gradeByName.put(name, g);
        }
        // 새 등급 이름이 지울 등급의 옛 이름과 같을 수 있으니, 지울 등급도 먼저 비켜 둔다.
        List<EventGrade> toDelete = existing.stream().filter(g -> !kept.contains(g.getSeq())).toList();
        toDelete.forEach(EventSeatPlanService::park);
        entityManager.flush();

        // 3) 좌석 생성·등급 변경
        List<EventSeat> toCreate = new ArrayList<>();
        Map<EventGrade, List<Long>> toChange = new LinkedHashMap<>(); // 새 등급(또는 값이 바뀐 등급) → 회차 좌석
        for (Map.Entry<Long, Seat> e : targetBySeatSeq.entrySet()) {
            EventGrade grade = gradeByName.get(targetGradeName.get(e.getKey()));
            EventSeat es = currentBySeatSeq.get(e.getKey());
            if (es == null) {
                toCreate.add(EventSeat.builder()
                        .event(event).seat(e.getValue()).grade(grade)
                        .status(SeatStatus.AVAILABLE)
                        .changeVersion(versionGenerator.next(event.getSeq()))
                        .build());
            } else if (!Objects.equals(es.getGrade().getSeq(), grade.getSeq()) || shownChanged.contains(grade.getSeq())) {
                toChange.computeIfAbsent(grade, k -> new ArrayList<>()).add(es.getSeq());
            }
            // 변동 없으면 그대로(changeVersion 유지)
        }
        if (!toCreate.isEmpty()) eventSeatRepository.saveAll(toCreate);
        toChange.forEach((grade, seqs) ->
                eventSeatRepository.changeGrade(seqs, grade, versionGenerator.next(event.getSeq())));
        entityManager.flush();

        // 4) 요청에 없는 등급 삭제(좌석 정리 뒤 — 좌석이 지울 등급을 가리킨 채로 지우지 않는다).
        //    메모리의 좌석은 아직 옛 등급을 가리키므로 엔티티 삭제 대신 벌크 삭제를 쓴다.
        if (!toDelete.isEmpty()) {
            eventGradeRepository.deleteAllByIdInBatch(toDelete.stream().map(EventGrade::getSeq).toList());
        }

        // 좌석 플랜이 바뀌었으니 seat-view 스냅샷 캐시 무효화
        seatViewSnapshotCache.evict(eventId);
    }

    /**
     * 회차 좌석을 지운다(미판매). 좌석을 먼저 잠근 뒤 예매를 확인해 그 사이 생긴 주문까지 본다.
     * 유효한 예매가 있으면 막고, 취소·만료·실패한 예매 항목은 연결만 끊는다(좌석 정보는 예매 항목에 스냅샷으로 남음).
     */
    private void removeSeats(List<EventSeat> seats) {
        if (seats.isEmpty()) return;
        List<Long> seqs = seats.stream().map(EventSeat::getSeq).toList();
        eventSeatRepository.lockBySeqs(seqs);
        Set<Long> booked = new HashSet<>(ticketingItemRepository.findBookedEventSeatSeqs(seqs));
        if (!booked.isEmpty()) {
            throw new BookedSeatRemovalException(seats.stream()
                    .filter(es -> booked.contains(es.getSeq()))
                    .map(es -> keyOf(es.getSeat()))
                    .toList());
        }
        ticketingItemRepository.detachEventSeats(seqs);
        eventSeatRepository.deleteAllByIdInBatch(seqs);
    }

    private static SeatKey keyOf(Seat seat) {
        return new SeatKey(seat.getSection(), seat.getRowNumber(), seat.getSeatNumber());
    }

    /**
     * 등급을 임시 이름으로 비켜 둔다. 저장하는 이름은 항상 trim 하므로, 공백으로 시작하는 이름은
     * 관리자가 지은 어떤 이름과도 겹치지 않는다.
     */
    private static void park(EventGrade g) {
        g.rename(" " + g.getSeq());
    }

    private void validate(List<GradeItem> items, List<PlanSeat> seats, Map<Long, EventGrade> existingBySeq) {
        Set<String> names = new HashSet<>();
        Set<Long> seqs = new HashSet<>();
        for (GradeItem item : items) {
            String name = item.getName() == null ? "" : item.getName().trim();
            if (name.isEmpty()) throw badRequest("등급 이름이 비어 있습니다.");
            if (name.length() > MAX_GRADE_NAME) throw badRequest("등급 이름은 " + MAX_GRADE_NAME + "자까지입니다: " + name);
            if (!names.add(name)) throw badRequest("등급 이름이 중복되었습니다: " + name);
            if (item.getPrice() == null || item.getPrice() < 0) throw badRequest("가격이 올바르지 않습니다: " + name);
            if (item.getColor() == null || !COLOR.matcher(item.getColor()).matches()) {
                throw badRequest("색은 #rrggbb 형식이어야 합니다: " + name);
            }
            if (item.getSeq() != null) {
                if (!existingBySeq.containsKey(item.getSeq())) throw badRequest("이 공연의 등급이 아닙니다: " + item.getSeq());
                if (!seqs.add(item.getSeq())) throw badRequest("같은 등급이 두 번 들어 있습니다: " + item.getSeq());
            }
        }
        for (PlanSeat ps : seats) {
            String grade = ps.getGrade() == null ? "" : ps.getGrade().trim();
            if (!names.contains(grade)) throw badRequest("등급표에 없는 등급입니다: " + ps.getGrade());
        }
    }

    private static ResponseStatusException badRequest(String reason) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, reason);
    }

    private Event findEvent(String eventId) {
        return eventRepository.findByEventIdAndDeletedDateIsNull(eventId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Event not found: " + eventId));
    }
}
