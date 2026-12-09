package cloudsoswift.podoR.support;

import cloudsoswift.podoR.domain.event.entity.Event;
import cloudsoswift.podoR.domain.event.entity.EventGrade;
import cloudsoswift.podoR.domain.event.entity.EventSeat;
import cloudsoswift.podoR.domain.event.entity.SeatStatus;
import cloudsoswift.podoR.domain.seat.entity.Seat;
import cloudsoswift.podoR.domain.ticketing.entity.TicketingItem;
import cloudsoswift.podoR.domain.ticketing.entity.TicketingOrder;
import cloudsoswift.podoR.domain.user.entity.Role;
import cloudsoswift.podoR.domain.user.entity.User;
import cloudsoswift.podoR.domain.venue.entity.Venue;

import org.springframework.boot.jpa.test.autoconfigure.TestEntityManager;

import java.time.LocalDateTime;

/** @DataJpaTest 픽스처용 un-persisted 엔티티 빌더 모음. 저장은 각 테스트의 TestEntityManager 가 담당. */
public final class EntityFixtures {

    private EntityFixtures() {}

    public static User user(String providerId) {
        return User.builder()
                .email(providerId + "@test.com").nickname("nick-" + providerId)
                .provider("KAKAO").providerId(providerId).role(Role.USER).build();
    }

    public static Venue venue(String name) {
        return Venue.builder().name(name).address("addr").build();
    }

    public static Seat seat(Venue venue, String section, String row, Integer number) {
        return Seat.builder().venue(venue).section(section).sectionKey(section).rowNumber(row)
                .seatNumber(number).isAvailable(true).build();
    }

    public static Event event(User host, Venue venue, String eventId, String seriesId) {
        LocalDateTime now = LocalDateTime.now();
        return Event.builder().host(host).venue(venue).eventId(eventId).seriesId(seriesId)
                .title("title").eventType("CONCERT").eventDate(now).ticketingDate(now).build();
    }

    public static EventGrade grade(Event event, String name, int price) {
        return EventGrade.builder().event(event).name(name).price(price).color("#e11d48").sortOrder(0).build();
    }

    /** 등급의 회차 좌석. 등급(과 그 회차)은 먼저 저장돼 있어야 한다. */
    public static EventSeat eventSeat(EventGrade grade, Seat seat, SeatStatus status, long changeVersion) {
        return EventSeat.builder().event(grade.getEvent()).seat(seat).grade(grade)
                .status(status).changeVersion(changeVersion).build();
    }

    /** TestEntityManager 테스트용: 회차의 VIP(10000원) 등급을 찾고, 없으면 저장해서 돌려준다. */
    public static EventGrade vipOf(TestEntityManager em, Event event) {
        return em.getEntityManager()
                .createQuery("SELECT g FROM EventGrade g WHERE g.event = :e AND g.name = 'VIP'", EventGrade.class)
                .setParameter("e", event)
                .getResultStream().findFirst()
                .orElseGet(() -> em.persist(grade(event, "VIP", 10000)));
    }

    public static TicketingOrder order(Event event, User user, String orderNumber, String status) {
        return TicketingOrder.builder().event(event).user(user).orderNumber(orderNumber)
                .totalPrice(10000).status(status).build();
    }

    public static TicketingItem item(TicketingOrder order, EventSeat eventSeat) {
        TicketingItem item = TicketingItem.of(eventSeat);
        order.addItem(item);
        return item;
    }
}
