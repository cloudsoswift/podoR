-- 방치 만료 스케줄러(1분 주기)의 "status = 'PENDING' AND ordered_at < cutoff" 조회용.
CREATE INDEX idx_ticketing_order_status_ordered_at ON ticketing_order (status, ordered_at);
