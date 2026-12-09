import apiClient from "@/lib/axios";

export interface SeatViewSeat {
  eventSeatSeq: number;
  section: string;
  rowNumber: string;
  seatNumber: number | null;
  grade: string;
  price: number;
  status: "AVAILABLE" | "SOLD";
  changeVersion: number;
}

export interface SeatViewGrade {
  name: string;
  price: number;
  color: string; // #rrggbb
}

export interface SeatViewSnapshot {
  eventId: string;
  cursor: number;
  layoutJson: string | null;
  seats: SeatViewSeat[];
  heldSeats: number[];
  grades?: SeatViewGrade[]; // sort_order 순. 배포 직후 옛 캐시 응답엔 없을 수 있다
}

export interface SeatViewChanges {
  cursor: number;
  seats: SeatViewSeat[];
  heldSeats: number[];
  grades?: SeatViewGrade[]; // sort_order 순. 배포 직후 옛 캐시 응답엔 없을 수 있다
}

export async function getSeatView(eventId: string): Promise<SeatViewSnapshot> {
  const { data } = await apiClient.get<SeatViewSnapshot>(`/events/${eventId}/seat-view`);
  return data;
}

export async function getSeatViewChanges(
  eventId: string,
  since: number,
  section?: string,
): Promise<SeatViewChanges> {
  const { data } = await apiClient.get<SeatViewChanges>(`/events/${eventId}/seat-view/changes`, {
    params: { since, section },
  });
  return data;
}
