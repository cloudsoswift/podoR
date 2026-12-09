package cloudsoswift.podoR.domain.event.entity;

import jakarta.persistence.*;
import lombok.AccessLevel;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;

/** 공연(회차)별 좌석 등급. 좌석(EventSeat)은 등급을 가리키기만 하고, 이름·가격·색은 여기 한 곳에 둔다. */
@Entity
@Table(
        name = "event_grade",
        uniqueConstraints = {
                @UniqueConstraint(name = "uk_event_grade_name", columnNames = {"event_seq", "name"})
        }
)
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class EventGrade {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long seq;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "event_seq", nullable = false)
    private Event event;

    @Column(nullable = false, length = 10)
    private String name;

    @Column(nullable = false)
    private Integer price;

    /** #rrggbb */
    @Column(nullable = false, length = 7)
    private String color;

    @Column(name = "sort_order", nullable = false)
    private Integer sortOrder;

    @Builder
    public EventGrade(Event event, String name, Integer price, String color, Integer sortOrder) {
        this.event = event;
        this.name = name;
        this.price = price;
        this.color = color;
        this.sortOrder = sortOrder;
    }

    public void update(String name, Integer price, String color, Integer sortOrder) {
        this.name = name;
        this.price = price;
        this.color = color;
        this.sortOrder = sortOrder;
    }

    /** 이름만 바꾼다. 한 번의 저장에서 두 등급 이름을 맞바꿀 때 임시 이름으로 비켜 두는 용도. */
    public void rename(String name) {
        this.name = name;
    }
}
