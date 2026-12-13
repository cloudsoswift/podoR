package cloudsoswift.podoR.db;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * V6(회차 예매 마감·취소 마감 시각)의 백필 검증.
 * V5 까지 적용한 DB 에 회차를 넣고 V6 를 적용해, 두 마감이 공연 30분 전으로 채워지는지 본다.
 * 스키마 일치 자체는 MigrationDriftTest 가 본다.
 */
class V6EventCloseDatesMigrationTest {

    private static final String DB = "podor_v6_check";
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

        flyway("5").migrate();
        try (Connection c = connect(); Statement st = c.createStatement()) {
            st.execute("INSERT INTO users(seq, email, nickname, provider, provider_id, role) "
                    + "VALUES (1, 'h@t', 'h', 'GOOGLE', 'h', 'ADMIN')");
            st.execute("INSERT INTO venue(seq, name, address) VALUES (1, 'v', 'a')");
            st.execute("INSERT INTO event(seq, host_seq, event_id, series_id, title, event_type, created_date, "
                    + "event_date, ticketing_date, venue_seq) VALUES "
                    + "(1, 1, 'E1', 'S1', 't', 'C', now(), '2026-12-24 19:00', '2026-12-01 20:00', 1)");
        }
        flyway(null).migrate();
    }

    private static Flyway flyway(String target) {
        var config = Flyway.configure()
                .dataSource(url, USER, PASSWORD)
                .schemas("podor")
                .defaultSchema("podor")
                .locations("classpath:db/migration");
        if (target != null) config.target(target);
        return config.load();
    }

    private static Connection connect() throws SQLException {
        return DriverManager.getConnection(url, USER, PASSWORD);
    }

    private static List<String> rows(String sql) throws SQLException {
        List<String> out = new ArrayList<>();
        try (Connection c = connect(); Statement st = c.createStatement(); ResultSet rs = st.executeQuery(sql)) {
            int cols = rs.getMetaData().getColumnCount();
            while (rs.next()) {
                StringBuilder sb = new StringBuilder();
                for (int i = 1; i <= cols; i++) {
                    if (i > 1) sb.append('|');
                    sb.append(rs.getString(i));
                }
                out.add(sb.toString());
            }
        }
        return out;
    }

    @Test
    void V6_은_두_마감을_공연_30분_전으로_채운다() throws SQLException {
        assertThat(rows("SELECT ticketing_close_date, refund_close_date FROM event WHERE seq = 1"))
                .containsExactly("2026-12-24 18:30:00|2026-12-24 18:30:00");
    }

    @Test
    void V6_이후_두_컬럼은_NOT_NULL() throws SQLException {
        assertThat(rows("SELECT column_name, is_nullable FROM information_schema.columns "
                + "WHERE table_schema = 'podor' AND table_name = 'event' "
                + "AND column_name IN ('ticketing_close_date', 'refund_close_date') ORDER BY column_name"))
                .containsExactly("refund_close_date|NO", "ticketing_close_date|NO");
    }
}
