import type { AxiosError } from "axios";
import apiClient from "@/lib/axios";

export interface GradeItem {
  seq: number | null; // 기존 등급이면 seq(이름을 바꿔도 같은 등급), 새 등급이면 null
  name: string;
  price: number;
  color: string; // #rrggbb
}

export interface PlanSeatKey {
  section: string; // 섹션 이름
  rowNumber: string; // 줄 이름
  seatNumber: number;
}

// 판매 좌석 1건 — 좌석 키 + 등급 이름.
export interface PlanSeat extends PlanSeatKey {
  grade: string;
}

export interface SeatPlanResponse {
  grades: GradeItem[]; // 표시 순서
  seats: PlanSeat[]; // 현재 판매 좌석
}

export interface SeatPlanPayload {
  grades: GradeItem[]; // 배열 순서 = 표시 순서
  seats: PlanSeat[]; // 판매할 좌석만
}

export async function getSeatPlan(eventId: string): Promise<SeatPlanResponse> {
  const { data } = await apiClient.get<SeatPlanResponse>(`/events/${eventId}/seat-plan`);
  return data;
}

export async function saveSeatPlan(eventId: string, payload: SeatPlanPayload): Promise<void> {
  await apiClient.put(`/events/${eventId}/seat-plan`, payload);
}

/** 예매된 좌석을 미판매로 바꾸려다 막힌 저장 오류면 그 좌석들, 다른 오류면 빈 배열. */
export function bookedSeatsOf(error: unknown): PlanSeatKey[] {
  const body = (error as AxiosError<{ code?: string; seats?: PlanSeatKey[] }>)?.response?.data;
  return body?.code === "SEAT_PLAN_BOOKED_SEATS" ? (body.seats ?? []) : [];
}
