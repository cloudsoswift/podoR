package cloudsoswift.podoR.domain.ticketing.compensation;

import cloudsoswift.podoR.domain.ticketing.compensation.PaymentCompensationService.Trigger;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/** 실패한 보상 취소 목록·재시도·해결 처리(관리자). */
@RestController
@RequiredArgsConstructor
@RequestMapping("/admin/payment-compensations")
@PreAuthorize("hasRole('ADMIN')")
public class AdminPaymentCompensationController {

    private static final int MAX_MEMO = 500;

    private final PaymentCompensationService service;

    @GetMapping
    public ResponseEntity<Page<PaymentCompensationResponse>> list(
            @RequestParam(defaultValue = PaymentCompensation.STATUS_UNRESOLVED) String status,
            @PageableDefault(sort = "createdAt", direction = Sort.Direction.DESC) Pageable pageable) {
        return ResponseEntity.ok(service.list(status, pageable).map(PaymentCompensationResponse::from));
    }

    @PostMapping("/{seq}/retry")
    public ResponseEntity<PaymentCompensationResponse> retry(@PathVariable Long seq, Authentication authentication) {
        Long adminSeq = (Long) authentication.getPrincipal();
        return ResponseEntity.ok(PaymentCompensationResponse.from(service.attempt(seq, Trigger.ADMIN, adminSeq)));
    }

    @PostMapping("/{seq}/resolve")
    public ResponseEntity<PaymentCompensationResponse> resolve(@PathVariable Long seq,
                                                               @RequestBody(required = false) ResolveCompensationRequest request,
                                                               Authentication authentication) {
        String memo = request == null ? null : request.memo();
        if (memo != null && memo.length() > MAX_MEMO) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "메모는 " + MAX_MEMO + "자 이하여야 합니다.");
        }
        Long adminSeq = (Long) authentication.getPrincipal();
        return ResponseEntity.ok(PaymentCompensationResponse.from(service.resolveManually(seq, adminSeq, memo)));
    }
}
