import apiClient from "@/lib/axios";
import { Page, PageParams } from "./types";

/** RETRYING: 자동 재시도 남음 / UNRESOLVED: 관리자 처리 필요 / RESOLVED: 끝(기록은 남음) */
export type CompensationStatus = "RETRYING" | "UNRESOLVED" | "RESOLVED";

/** 실패한 보상 취소(승인 뒤 주문 확정 실패 시 토스 전액 취소) 한 건. */
export interface PaymentCompensation {
  seq: number;
  orderNumber: string;
  paymentKey: string;
  amount: number;
  status: CompensationStatus;
  attempts: number;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  createdAt: string;
  resolvedAt: string | null;
  resolution: string | null;
  resolvedBy: number | null;
  memo: string | null;
}

export interface ListCompensationsParams extends PageParams {
  status?: CompensationStatus | "ALL";
}

export async function listCompensations(params: ListCompensationsParams): Promise<Page<PaymentCompensation>> {
  const { data } = await apiClient.get<Page<PaymentCompensation>>("/admin/payment-compensations", { params });
  return data;
}

/** 지금 한 번 다시 시도(토스 조회 → 필요하면 취소). 실패하면 미해결로 남는다. */
export async function retryCompensation(seq: number): Promise<PaymentCompensation> {
  const { data } = await apiClient.post<PaymentCompensation>(`/admin/payment-compensations/${seq}/retry`);
  return data;
}

/** 토스를 부르지 않고 해결로 표시(콘솔에서 직접 환불한 경우 등). */
export async function resolveCompensation(seq: number, memo: string | null): Promise<PaymentCompensation> {
  const { data } = await apiClient.post<PaymentCompensation>(`/admin/payment-compensations/${seq}/resolve`, {
    memo,
  });
  return data;
}
