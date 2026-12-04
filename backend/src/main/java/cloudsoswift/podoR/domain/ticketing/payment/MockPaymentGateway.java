package cloudsoswift.podoR.domain.ticketing.payment;

import cloudsoswift.podoR.domain.ticketing.entity.Payment;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * 항상 승인/취소에 성공하는 가짜 PG. 테스트 훅(failNext, failCancelFor, onNextConfirm, onNextCancel,
 * stubLookup, failLookupFor)과 호출 기록을 제공한다. 결제 조회는 기본으로 DONE 을 돌려준다.
 */
@Component
@ConditionalOnProperty(name = "payment.gateway", havingValue = "mock", matchIfMissing = true)
public class MockPaymentGateway implements PaymentGateway {

    public record ConfirmCall(String paymentKey, String orderId, long amount) {
    }

    public record CancelCall(String paymentKey, long cancelAmount, String reason, String idempotencyKey) {
    }

    private final Object lock = new Object();
    private final List<ConfirmCall> confirmCalls = new ArrayList<>();
    private final List<CancelCall> cancelCalls = new ArrayList<>();
    private String failCode;
    private String failMessage;
    private Runnable afterConfirm;
    private Runnable beforeCancel;
    private final Map<String, PaymentGatewayException> cancelFailures = new HashMap<>();
    private final List<String> lookupCalls = new ArrayList<>();
    private final Map<String, String> lookupStatuses = new HashMap<>();
    private final Map<String, PaymentGatewayException> lookupFailures = new HashMap<>();

    @Override
    public ConfirmResult confirm(String paymentKey, String orderId, long amount) {
        Runnable hook;
        synchronized (lock) {
            confirmCalls.add(new ConfirmCall(paymentKey, orderId, amount));
            throwIfFailArmed();
            hook = afterConfirm;
            afterConfirm = null;
        }
        if (hook != null) {
            hook.run();
        }
        return new ConfirmResult(Payment.METHOD_MOCK);
    }

    @Override
    public void cancel(String paymentKey, long cancelAmount, String reason, String idempotencyKey) {
        Runnable hook;
        synchronized (lock) {
            hook = beforeCancel;
            beforeCancel = null;
        }
        if (hook != null) {
            hook.run();
        }
        synchronized (lock) {
            cancelCalls.add(new CancelCall(paymentKey, cancelAmount, reason, idempotencyKey));
            PaymentGatewayException targeted = cancelFailures.remove(paymentKey);
            if (targeted != null) {
                throw targeted;
            }
            throwIfFailArmed();
        }
    }

    @Override
    public PaymentLookup lookup(String paymentKey) {
        synchronized (lock) {
            lookupCalls.add(paymentKey);
            PaymentGatewayException failure = lookupFailures.remove(paymentKey);
            if (failure != null) {
                throw failure;
            }
            return new PaymentLookup(lookupStatuses.getOrDefault(paymentKey, "DONE"));
        }
    }

    /** 이 paymentKey 의 조회 결과(토스 Payment.status)를 정한다. 정하지 않으면 DONE. */
    public void stubLookup(String paymentKey, String status) {
        synchronized (lock) {
            lookupStatuses.put(paymentKey, status);
        }
    }

    /** 이 paymentKey 의 다음 조회 1회를 실패시킨다. */
    public void failLookupFor(String paymentKey, String code, String message) {
        synchronized (lock) {
            lookupFailures.put(paymentKey, new PaymentGatewayException(code, message));
        }
    }

    public List<String> lookupCalls() {
        synchronized (lock) {
            return List.copyOf(lookupCalls);
        }
    }

    /** 다음 호출(승인 또는 취소) 1회를 주어진 코드/메시지로 실패시킨다. */
    public void failNext(String code, String message) {
        synchronized (lock) {
            failCode = code;
            failMessage = message;
        }
    }

    /** 이 paymentKey 의 다음 취소 1회를 실패시킨다(여러 주문 중 특정 주문만 실패시키는 시나리오용). */
    public void failCancelFor(String paymentKey, String code, String message) {
        synchronized (lock) {
            cancelFailures.put(paymentKey, new PaymentGatewayException(code, message));
        }
    }

    /** 다음 승인 직후 1회 실행할 동작을 등록한다(동시성 시나리오 재현용). */
    public void onNextConfirm(Runnable action) {
        synchronized (lock) {
            afterConfirm = action;
        }
    }

    /** 다음 취소 직전에 1회 실행할 동작을 등록한다(취소가 어느 트랜잭션 안에서 불리는지 확인용). */
    public void onNextCancel(Runnable action) {
        synchronized (lock) {
            beforeCancel = action;
        }
    }

    public List<ConfirmCall> confirmCalls() {
        synchronized (lock) {
            return List.copyOf(confirmCalls);
        }
    }

    public List<CancelCall> cancelCalls() {
        synchronized (lock) {
            return List.copyOf(cancelCalls);
        }
    }

    /** 테스트 격리용: 훅과 기록을 모두 비운다. */
    public void reset() {
        synchronized (lock) {
            confirmCalls.clear();
            cancelCalls.clear();
            failCode = null;
            failMessage = null;
            afterConfirm = null;
            beforeCancel = null;
            cancelFailures.clear();
            lookupCalls.clear();
            lookupStatuses.clear();
            lookupFailures.clear();
        }
    }

    private void throwIfFailArmed() {
        if (failCode != null) {
            String code = failCode;
            String message = failMessage;
            failCode = null;
            failMessage = null;
            throw new PaymentGatewayException(code, message);
        }
    }
}
