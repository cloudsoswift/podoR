import apiClient from "@/lib/axios";

export interface GradeItem {
  seq: number | null; // 기존 등급이면 seq(이름을 바꿔도 같은 등급), 새 등급이면 null
  name: string;
  price: number;
  color: string; // #rrggbb
}

// 판매 좌석 1건 — 좌석 키(섹션 이름, 줄 이름, 번호) + 등급 이름.
export interface PlanSeat {
  section: string;
  rowNumber: string;
  seatNumber: number;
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
