package cloudsoswift.podoR.domain.event.entity;

import cloudsoswift.podoR.domain.seat.entity.Seat;
import jakarta.persistence.*;
import lombok.AccessLevel;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;

@Entity
@Table(
        name = "event_seat",
        uniqueConstraints = {
                @UniqueConstraint(name = "uk_event_seat", columnNames = {"event_seq", "seat_seq"})
        },
        indexes = {
                @Index(name = "ix_event_seat_change", columnList = "event_seq, change_version")
        }
)
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class EventSeat {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long seq;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "event_seq", nullable = false)
    private Event event;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "seat_seq", nullable = false)
    private Seat seat;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "grade_seq", nullable = false)
    private EventGrade grade;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private SeatStatus status = SeatStatus.AVAILABLE;

    @Column(name = "change_version", nullable = false)
    private Long changeVersion;

    @Builder
    public EventSeat(Event event, Seat seat, EventGrade grade,
                     SeatStatus status, Long changeVersion) {
        this.event = event;
        this.seat = seat;
        this.grade = grade;
        this.status = status != null ? status : SeatStatus.AVAILABLE;
        this.changeVersion = changeVersion;
    }

    /** 등급 이름. 주문 항목 스냅샷·좌석 현황 응답이 쓴다. */
    public String getSeatGrade() {
        return grade.getName();
    }

    /** 가격은 등급표의 값이다. */
    public Integer getPrice() {
        return grade.getPrice();
    }

    /** 등급 변경(재편집 diff). changeVersion 은 호출부에서 새 값으로 갱신. */
    public void changeGrade(EventGrade grade, Long changeVersion) {
        this.grade = grade;
        this.changeVersion = changeVersion;
    }

    /** 등급 가격이 바뀌는 등 좌석 자체는 그대로지만 증분 피드에 다시 실어야 할 때. */
    public void bumpVersion(Long changeVersion) {
        this.changeVersion = changeVersion;
    }

    /** 판매 상태 변경(Phase 2). changeVersion 은 호출부에서 새 값으로 갱신. */
    public void updateStatus(SeatStatus status, Long changeVersion) {
        this.status = status;
        this.changeVersion = changeVersion;
    }
}
