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
 * V5(event_grade 도입)의 백필 검증.
 * V4 까지 적용한 DB 에 옛 구조(event_seat.seat_grade/price)로 데이터를 넣고, V5 를 적용해 결과를 본다.
 * 스키마 일치 자체는 MigrationDriftTest 가 본다.
 */
class V5EventGradeMigrationTest {

    private static final String DB = "podor_v5_check";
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

        flyway("4").migrate();
        try (Connection c = connect(); Statement st = c.createStatement()) {
            st.execute("INSERT INTO users(seq, email, nickname, provider, provider_id, role) "
                    + "VALUES (1, 'h@t', 'h', 'GOOGLE', 'h', 'ADMIN')");
            st.execute("INSERT INTO venue(seq, name, address) VALUES (1, 'v', 'a')");
            for (int n = 1; n <= 8; n++) {
                st.execute("INSERT INTO seat(seq, venue_seq, section, section_key, row_number, seat_number) "
                        + "VALUES (" + n + ", 1, 'A', 'a', '1', " + n + ")");
            }
            st.execute("INSERT INTO event(seq, host_seq, event_id, series_id, title, event_type, created_date, "
                    + "event_date, ticketing_date, venue_seq) VALUES "
                    + "(1, 1, 'E1', 'S1', 't', 'C', now(), now(), now(), 1),"
                    + "(2, 1, 'E2', 'S2', 't', 'C', now(), now(), now(), 1)");
            // E1: VIP 150000 ×2, R 110000 ×3
            insertSeat(st, 1, 1, 1, "VIP", 150000);
            insertSeat(st, 2, 1, 2, "VIP", 150000);
            insertSeat(st, 3, 1, 3, "R", 110000);
            insertSeat(st, 4, 1, 4, "R", 110000);
            insertSeat(st, 5, 1, 5, "R", 110000);
            // E2: S 90000 ×1, S 80000 ×2
            insertSeat(st, 6, 2, 6, "S", 90000);
            insertSeat(st, 7, 2, 7, "S", 80000);
            insertSeat(st, 8, 2, 8, "S", 80000);
        }
        flyway(null).migrate();
    }

    private static void insertSeat(Statement st, long seq, long event, long seat, String grade, int price)
            throws SQLException {
        st.execute("INSERT INTO event_seat(seq, event_seq, seat_seq, seat_grade, price, status, change_version) "
                + "VALUES (" + seq + ", " + event + ", " + seat + ", '" + grade + "', " + price + ", 'AVAILABLE', 0)");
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
    void 등급마다_한_행을_만들고_가격_내림차순으로_순서와_팔레트_색을_준다() throws SQLException {
        assertThat(rows("SELECT name, price, color, sort_order FROM event_grade WHERE event_seq = 1 ORDER BY sort_order"))
                .containsExactly("VIP|150000|#e11d48|0", "R|110000|#7c3aed|1");
    }

    @Test
    void 같은_등급에_가격이_여럿이면_좌석이_가장_많은_가격을_쓴다() throws SQLException {
        assertThat(rows("SELECT name, price FROM event_grade WHERE event_seq = 2")).containsExactly("S|80000");
    }

    @Test
    void 좌석은_grade_seq로_연결되고_옛_컬럼은_없어진다() throws SQLException {
        assertThat(rows("SELECT es.seq, g.name FROM event_seat es JOIN event_grade g ON g.seq = es.grade_seq "
                + "AND g.event_seq = es.event_seq ORDER BY es.seq"))
                .containsExactly("1|VIP", "2|VIP", "3|R", "4|R", "5|R", "6|S", "7|S", "8|S");
        assertThat(rows("SELECT column_name FROM information_schema.columns WHERE table_schema = 'podor' "
                + "AND table_name = 'event_seat' AND column_name IN ('seat_grade', 'price', 'grade_seq')"))
                .containsExactly("grade_seq");
    }

    @Test
    void 회차별로_순서를_따로_매긴다() throws SQLException {
        assertThat(rows("SELECT event_seq, min(sort_order) FROM event_grade GROUP BY event_seq ORDER BY event_seq"))
                .containsExactly("1|0", "2|0");
    }
}
