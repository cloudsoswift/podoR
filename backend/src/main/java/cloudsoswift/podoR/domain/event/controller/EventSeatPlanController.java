package cloudsoswift.podoR.domain.event.controller;

import cloudsoswift.podoR.domain.event.dto.EventSeatPlanRequest;
import cloudsoswift.podoR.domain.event.dto.EventSeatPlanResponse;
import cloudsoswift.podoR.domain.event.service.BookedSeatRemovalException;
import cloudsoswift.podoR.domain.event.service.EventSeatPlanService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

@RestController
@RequiredArgsConstructor
@RequestMapping("/events/{eventId}/seat-plan")
public class EventSeatPlanController {

    private final EventSeatPlanService eventSeatPlanService;

    @GetMapping
    @PreAuthorize("@eventSecurity.isOwner(#eventId) or hasRole('ADMIN')")
    public ResponseEntity<EventSeatPlanResponse> getPlan(@PathVariable String eventId) {
        return ResponseEntity.ok(eventSeatPlanService.getPlan(eventId));
    }

    @PutMapping
    @PreAuthorize("@eventSecurity.isOwner(#eventId) or hasRole('ADMIN')")
    public ResponseEntity<Void> savePlan(@PathVariable String eventId,
                                         @RequestBody EventSeatPlanRequest request) {
        eventSeatPlanService.savePlan(eventId, request);
        return ResponseEntity.noContent().build();
    }

    /** 예매된 좌석을 미판매로 바꾸려 하면 409 + 좌석 목록. 프론트가 그 좌석을 지도에 선택해 준다. */
    @ExceptionHandler(BookedSeatRemovalException.class)
    public ProblemDetail handleBookedSeatRemoval(BookedSeatRemovalException e) {
        ProblemDetail pd = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, e.getMessage());
        pd.setProperty("code", "SEAT_PLAN_BOOKED_SEATS");
        pd.setProperty("seats", e.getSeats());
        return pd;
    }
}
