import { SeatmapCancelPreview, SeatmapCancelSeat } from "@/components/seatmap/core/seatmapApi";
import { formatDateTime } from "@/lib/format";

const seatLabel = (s: SeatmapCancelSeat) =>
  `${s.section} ${s.rowNumber}열${s.seatNumber === null ? "" : ` ${s.seatNumber}번`} · ${s.grade}`;

interface Props {
  preview: SeatmapCancelPreview;
  /** 확인하는 사이 취소 대상이 바뀌어 다시 뜬 경우. */
  changed: boolean;
}

/** 좌석맵 저장으로 취소될 예매: 요약 + 회차별 아코디언(주문번호·예매자·좌석·금액). */
export default function CancelPreviewDetails({ preview, changed }: Props) {
  const single = preview.events.length === 1;

  return (
    <div className="flex min-h-0 flex-col gap-3 text-sm">
      {changed && (
        <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800">
          확인하는 사이 취소될 예매가 바뀌었습니다. 바뀐 내용을 다시 확인해 주세요.
        </p>
      )}
      <div className="text-gray-600">
        <p>이 저장으로 사라지거나 사용 안 함이 된 좌석의 예매가 취소됩니다.</p>
        <p className="mt-1 font-semibold text-gray-900">
          {`주문 ${preview.cancelOrderCount}건(${preview.cancelSeatCount}석)`}
        </p>
      </div>

      {/* 여기만 스크롤한다. 안내와 요약은 목록을 내려도 보여야 한다. */}
      <div
        role="region"
        aria-label="취소될 예매 목록"
        tabIndex={0}
        className="min-h-0 space-y-3 overflow-y-auto"
      >
        {preview.events.map((e) => (
          <details key={e.eventId} open={single} className="group rounded-lg border border-gray-200">
            <summary className="flex cursor-pointer list-none items-center gap-3 px-3 py-2 hover:bg-gray-50 [&::-webkit-details-marker]:hidden">
              <span aria-hidden className="shrink-0 text-gray-400 transition-transform group-open:rotate-90">
                ▸
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-gray-900">{e.title}</span>
                <span className="block text-xs text-gray-500">{formatDateTime(e.eventDate)}</span>
              </span>
              <span className="shrink-0 text-xs text-gray-600">{`주문 ${e.orders.length}건 · ${e.seatCount}석`}</span>
            </summary>
            <ul className="divide-y divide-gray-100 border-t border-gray-200">
              {e.orders.map((o) => (
                <li key={o.orderNumber} aria-label={`주문 ${o.orderNumber}`} className="px-3 py-2">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate font-medium text-gray-800">{o.nickname}</span>
                    <span className="shrink-0 text-gray-800">
                      {`${o.seats.reduce((sum, s) => sum + s.price, 0).toLocaleString()}원`}
                    </span>
                  </div>
                  <p className="break-all text-xs text-gray-400">{o.orderNumber}</p>
                  <ul className="mt-1 flex flex-wrap gap-1">
                    {o.seats.map((s) => (
                      <li key={s.itemSeq} className="rounded bg-gray-100 px-2 py-0.5 text-xs text-gray-700">
                        {seatLabel(s)}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </details>
        ))}
      </div>
    </div>
  );
}
