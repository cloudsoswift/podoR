-- 공연별 등급표. 좌석마다 복사돼 있던 등급 이름·가격을 한 곳으로 모으고, 좌석은 등급을 가리키기만 한다.
-- 주문 항목(ticketing_item)의 등급·가격 스냅샷은 그대로 둔다(결제 당시 값).

CREATE TABLE event_grade (
    seq        bigserial   NOT NULL,
    event_seq  bigint      NOT NULL,
    name       varchar(10) NOT NULL,
    price      integer     NOT NULL,
    color      varchar(7)  NOT NULL,
    sort_order integer     NOT NULL,
    CONSTRAINT "PK_EVENT_GRADE" PRIMARY KEY (seq),
    CONSTRAINT uk_event_grade_name UNIQUE (event_seq, name),
    CONSTRAINT "FK_event_TO_event_grade_1" FOREIGN KEY (event_seq) REFERENCES event(seq)
);
COMMENT ON COLUMN event_grade.color      IS '#rrggbb';
COMMENT ON COLUMN event_grade.sort_order IS '등급표 표시 순서(0부터)';

-- 백필: (회차, 등급 이름)마다 등급 1개.
-- 같은 등급에 가격이 여럿이면 좌석이 가장 많은 가격(동률이면 큰 값). 순서·색은 가격 내림차순(동률이면 이름순)으로 기본 팔레트를 차례로.
WITH price_counts AS (
    SELECT event_seq, seat_grade, price, count(*) AS c
    FROM event_seat
    GROUP BY event_seq, seat_grade, price
),
picked AS (
    SELECT DISTINCT ON (event_seq, seat_grade) event_seq, seat_grade, price
    FROM price_counts
    ORDER BY event_seq, seat_grade, c DESC, price DESC
),
ordered AS (
    SELECT event_seq, seat_grade, price,
           row_number() OVER (PARTITION BY event_seq ORDER BY price DESC, seat_grade) - 1 AS ord
    FROM picked
)
INSERT INTO event_grade (event_seq, name, price, color, sort_order)
SELECT event_seq, seat_grade, price,
       (ARRAY['#e11d48', '#7c3aed', '#0284c7', '#059669', '#ea580c',
              '#db2777', '#0d9488', '#65a30d', '#c026d3', '#92400e'])[(ord % 10) + 1],
       ord
FROM ordered;

ALTER TABLE event_seat ADD COLUMN grade_seq bigint;

UPDATE event_seat es
SET grade_seq = g.seq
FROM event_grade g
WHERE g.event_seq = es.event_seq AND g.name = es.seat_grade;

ALTER TABLE event_seat ALTER COLUMN grade_seq SET NOT NULL;
ALTER TABLE event_seat
    ADD CONSTRAINT "FK_event_grade_TO_event_seat_1" FOREIGN KEY (grade_seq) REFERENCES event_grade(seq);
CREATE INDEX ix_event_seat_grade ON event_seat (grade_seq);

ALTER TABLE event_seat DROP COLUMN seat_grade;
ALTER TABLE event_seat DROP COLUMN price;
