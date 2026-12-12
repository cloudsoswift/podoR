-- 회차별 예매 마감·취소 마감 시각.
-- 기존 회차는 둘 다 공연 30분 전으로 채운다(취소 마감은 지금까지의 공통 규칙과 같은 값).
ALTER TABLE event ADD COLUMN ticketing_close_date timestamp;
ALTER TABLE event ADD COLUMN refund_close_date timestamp;

UPDATE event
SET ticketing_close_date = event_date - interval '30 minutes',
    refund_close_date    = event_date - interval '30 minutes';

ALTER TABLE event ALTER COLUMN ticketing_close_date SET NOT NULL;
ALTER TABLE event ALTER COLUMN refund_close_date SET NOT NULL;
