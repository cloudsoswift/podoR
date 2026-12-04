package cloudsoswift.podoR.domain.ticketing.compensation;

/** 관리자 "해결 처리" 요청. memo 는 선택(최대 500자). */
public record ResolveCompensationRequest(String memo) {
}
