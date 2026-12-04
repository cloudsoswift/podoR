package cloudsoswift.podoR.domain.ticketing.compensation;

/** 같은 보상 기록에 다른 시도가 진행 중이다(진행 중 표시가 아직 유효). */
public class AttemptInProgressException extends RuntimeException {

    public AttemptInProgressException() {
        super("다른 시도가 진행 중입니다.");
    }
}
