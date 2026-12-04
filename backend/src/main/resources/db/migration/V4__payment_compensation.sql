-- 보상 취소(승인 뒤 주문 확정 실패 시 토스 전액 취소)가 실패한 건. 자동 재시도(5분 주기)와 관리자 처리 대상.
-- 주문 행 FK 는 두지 않는다 — 기록은 주문 상태와 무관하게 남아야 하고, 지우지 않는다(해결되면 상태만 바뀜).
CREATE TABLE payment_compensation (
    seq                bigserial    NOT NULL,
    order_number       varchar(100) NOT NULL,
    payment_key        varchar(255) NOT NULL,
    amount             bigint       NOT NULL,
    status             varchar(20)  NOT NULL,
    attempts           integer      NOT NULL,
    last_error_code    varchar(50),
    last_error_message varchar(500),
    created_at         timestamp    NOT NULL,
    resolved_at        timestamp,
    resolution         varchar(20),
    resolved_by        bigint,
    memo               varchar(500),
    attempt_started_at timestamp,
    version            bigint       NOT NULL DEFAULT 0,
    CONSTRAINT "PK_PAYMENT_COMPENSATION" PRIMARY KEY (seq),
    CONSTRAINT uk_payment_compensation_order UNIQUE (order_number)
);

-- 스케줄러(RETRYING)·관리자 목록(상태 필터) 조회용
CREATE INDEX idx_payment_compensation_status ON payment_compensation (status);
