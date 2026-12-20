package cloudsoswift.podoR.db;

import cloudsoswift.podoR.domain.event.repository.EventSeatRepository;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * 좌석맵 저장·좌석 배치 저장의 회차 좌석 잠금(EventSeatRepository.LOCK_BY_SEAT_SEQS_SQL, LOCK_BY_SEQS_SQL)이 실제 PostgreSQL 에서
 * 예매 항목 INSERT(FK 검사의 FOR KEY SHARE)를 막는지 확인한다. H2 로는 이 잠금 충돌을 재현할 수 없다.
 */
class EventSeatLockPostgresTest {

    private static final String DB = "podor_lock_check";
    private static final String USER = "postgres";
    private static final String PASSWORD = "test-password";

    private static final GenericContainer<?> POSTGRES = new GenericContainer<>("postgres:16")
            .withEnv("POSTGRES_DB", DB)
            .withEnv("POSTGRES_USER", USER)
            .withEnv("POSTGRES_PASSWORD", PASSWORD)
            .withExposedPorts(5432)
            .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*", 2));

    private static String url;

    @BeforeAll
    static void migrate() throws SQLException {
        POSTGRES.start();
        url = "jdbc:postgresql://%s:%d/%s?currentSchema=podor"
                .formatted(POSTGRES.getHost(), POSTGRES.getMappedPort(5432), DB);
        Flyway.configure()
                .dataSource(url, USER, PASSWORD)
                .schemas("podor")
                .defaultSchema("podor")
                .locations("classpath:db/migration")
                .load()
                .migrate();
        try (Connection c = connect(); Statement st = c.createStatement()) {
            st.execute("INSERT INTO users(seq, email, nickname, provider, provider_id, role) "
                    + "VALUES (1, 'h@t', 'h', 'GOOGLE', 'h', 'ADMIN')");
            st.execute("INSERT INTO venue(seq, name, address) VALUES (1, 'v', 'a')");
            st.execute("INSERT INTO seat(seq, venue_seq, section, section_key, row_number, seat_number) "
                    + "VALUES (1, 1, 'A구역', 'k1', 'A', 1)");
            st.execute("INSERT INTO event(seq, host_seq, event_id, series_id, title, event_type, created_date, "
                    + "event_date, ticketing_date, ticketing_close_date, refund_close_date, venue_seq) VALUES "
                    + "(1, 1, 'E1', 'S1', 't', 'C', now(), now() + interval '10 day', now() - interval '1 day', "
                    + "now() + interval '9 day', now() + interval '9 day', 1)");
            st.execute("INSERT INTO event_grade(seq, event_seq, name, price, color, sort_order) "
                    + "VALUES (1, 1, 'VIP', 10000, '#000000', 0)");
            st.execute("INSERT INTO ticketing_order(seq, event_seq, user_seq, order_number, total_price, status) "
                    + "VALUES (1, 1, 1, 'O1', 10000, 'PENDING')");
        }
    }

    @AfterAll
    static void stop() {
        POSTGRES.stop();
    }

    @BeforeEach
    void eventSeat() throws SQLException {
        try (Connection c = connect(); Statement st = c.createStatement()) {
            st.execute("DELETE FROM ticketing_item");
            st.execute("DELETE FROM event_seat");
            st.execute("INSERT INTO event_seat(seq, event_seq, seat_seq, grade_seq, status, change_version) "
                    + "VALUES (1, 1, 1, 1, 'AVAILABLE', 0)");
        }
    }

    private static Connection connect() throws SQLException {
        return DriverManager.getConnection(url, USER, PASSWORD);
    }

    /** 다른 연결에서 회차 좌석 1을 참조하는 예매 항목을 넣는다(prepareOrder 의 INSERT 와 같은 FK 검사). */
    private static CompletableFuture<Void> insertItemAsync() {
        return CompletableFuture.runAsync(() -> {
            try (Connection c = connect(); Statement st = c.createStatement()) {
                st.execute("INSERT INTO ticketing_item(ticketing_order_seq, event_seat_seq, section, row_number, "
                        + "seat_number, seat_grade, price, status) VALUES (1, 1, 'A구역', 'A', 1, 'VIP', 10000, 'PENDING')");
            } catch (SQLException e) {
                throw new RuntimeException(e);
            }
        });
    }

    private static Connection lockWith(String sql) throws SQLException {
        Connection a = connect();
        a.setAutoCommit(false);
        try (PreparedStatement ps = a.prepareStatement(sql)) {
            ps.setLong(1, 1L);
            ps.executeQuery().close();
        }
        return a;
    }

    @ParameterizedTest
    @ValueSource(strings = {EventSeatRepository.LOCK_BY_SEAT_SEQS_SQL, EventSeatRepository.LOCK_BY_SEQS_SQL})
    void FOR_UPDATE_는_예매항목_INSERT를_막고_삭제_커밋_뒤_FK_위반(String lockSql) throws Exception {
        String sql = lockSql.replaceAll(":\\w+", "?");
        try (Connection a = lockWith(sql)) {
            CompletableFuture<Void> insert = insertItemAsync();
            Thread.sleep(500);
            assertThat(insert.isDone()).isFalse();

            try (Statement st = a.createStatement()) {
                st.execute("DELETE FROM event_seat WHERE seq = 1");
            }
            a.commit();

            assertThatThrownBy(() -> insert.get(5, TimeUnit.SECONDS))
                    .isInstanceOf(ExecutionException.class)
                    .satisfies(e -> {
                        SQLException sqlEx = (SQLException) e.getCause().getCause();
                        assertThat(sqlEx.getSQLState()).isEqualTo("23503");
                    });
        }
    }

    @Test
    void FOR_NO_KEY_UPDATE_는_INSERT를_막지_못한다() throws Exception {
        // JPA PESSIMISTIC_WRITE 가 PostgreSQL 에서 낼 수 있는 잠금. FK 검사(FOR KEY SHARE)와 충돌하지 않는다.
        try (Connection a = lockWith("SELECT seq FROM event_seat WHERE seat_seq IN (?) ORDER BY seq FOR NO KEY UPDATE")) {
            insertItemAsync().get(2, TimeUnit.SECONDS);
            a.rollback();
        }
    }
}
