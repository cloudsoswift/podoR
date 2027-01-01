import apiClient from "@/lib/axios";

export type DateBasis = "BOOKED" | "WATCHED";

/** 예매(주문) 상태 표시 문구. 모르는 값은 그대로 보여 준다. */
const TICKET_STATUS_LABEL: Record<string, string> = {
  PAID: "결제 완료",
  PARTIALLY_CANCELLED: "부분 취소",
  CANCELLED: "취소 완료",
};

export const ticketStatusLabel = (status: string) => TICKET_STATUS_LABEL[status] ?? status;

export interface TicketSummary {
  eventId: string;
  orderNumber: string;
  eventTitle: string;
  venueName: string;
  eventDate: string;
  orderedAt: string;
  status: string;
  totalPrice: number;
  seatCount: number;
}

export interface TicketSeat {
  itemSeq: number;
  section: string;
  rowNumber: string;
  seatNumber: number | null;
  grade: string;
  price: number;
  status: "PAID" | "CANCELLED";
  cancelledAt: string | null;
  cancelReason: "USER" | "VENUE_CHANGE" | null; // null: 사유 기록 전에 취소된 좌석
}

export interface TicketDetail {
  eventId: string;
  orderNumber: string;
  orderedAt: string;
  status: string; // PAID / PARTIALLY_CANCELLED / CANCELLED
  cancelledAt: string | null;
  cancellableUntil: string; // 관객 취소 마감 시각. 이 시각부터는 취소할 수 없다
  totalPrice: number;
  eventTitle: string;
  venueName: string;
  eventDate: string;
  seats: TicketSeat[];
}

export async function listMyTickets(params: {
  dateBasis: DateBasis;
  year: number;
  month: number;
}): Promise<TicketSummary[]> {
  const { data } = await apiClient.get<TicketSummary[]>("/users/mytickets", { params });
  return data;
}

export async function getMyTicket(orderNumber: string): Promise<TicketDetail> {
  const { data } = await apiClient.get<TicketDetail>(`/users/mytickets/${orderNumber}`);
  return data;
}
