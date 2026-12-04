package cloudsoswift.podoR.domain.ticketing.payment;

/** 결제 조회 결과. status 는 토스 Payment.status 원문(DONE, CANCELED, EXPIRED …). */
public record PaymentLookup(String status) {
}
