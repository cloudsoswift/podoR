import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PanZoom } from "@/components/seatmap/core/usePanZoom";
import { CLICK_SLOP } from "@/components/seatmap/core/viewport";

export interface PlanSelectableSeat {
  key: string;
  x: number;
  y: number;
  r: number;
  selectable: boolean; // 사용 안 함·번호 없는 좌석은 false
}

interface Point {
  x: number;
  y: number;
}

interface Drag {
  start: Point;
  last: Point;
  moved: boolean;
  hitKey: string | null; // 눌린 좌석(선택 가능한 좌석일 때만)
  additive: boolean; // Shift
}

/** 눌린 요소가 좌석이면 그 키. 좌석 요소는 data-plan-seat 속성을 단다. */
function hitSeatKey(target: EventTarget | null): string | null {
  const el = target as Element | null;
  return el?.getAttribute?.("data-plan-seat") ?? null;
}

/**
 * 플래너 캔버스 좌석 선택.
 * 빈 곳 왼쪽 드래그 = 마퀴(교체, Shift면 추가), 좌석 클릭 = 그 좌석만, Shift+클릭 = 토글,
 * 가운데 버튼 드래그 = 화면 이동, Esc = 해제(입력칸 포커스 중엔 무시).
 */
export function usePlanSelection(pz: PanZoom, seats: PlanSelectableSeat[]) {
  const [picked, setSelected] = useState<Set<string>>(new Set());
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const clear = useCallback(() => setSelected(new Set()), []);
  const select = useCallback((keys: Iterable<string>) => setSelected(new Set(keys)), []); // 지금 선택을 바꾼다

  // 지금 화면에 있고 선택 가능한 좌석만 선택으로 친다(배치가 바뀌어 사라진 좌석은 빠진다).
  const selected = useMemo(() => {
    if (picked.size === 0) return picked;
    const ok = new Set(seats.filter((s) => s.selectable).map((s) => s.key));
    return new Set([...picked].filter((k) => ok.has(k)));
  }, [picked, seats]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) {
        return;
      }
      setSelected(new Set());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const toggle = useCallback((key: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  function onPointerDown(e: React.PointerEvent) {
    if (e.button === 1) {
      pz.beginPan(e);
      return;
    }
    if (e.button !== 0) return;
    const p = pz.toContent(e);
    const key = hitSeatKey(e.target);
    const hit = key && seats.some((s) => s.key === key && s.selectable) ? key : null;
    pz.svgRef.current?.setPointerCapture?.(e.pointerId);
    dragRef.current = { start: p, last: p, moved: false, hitKey: hit, additive: e.shiftKey };
  }

  function onPointerMove(e: React.PointerEvent) {
    if (pz.updatePan(e)) return;
    const drag = dragRef.current;
    if (!drag) return;
    if (e.buttons === 0) {
      // 캔버스 밖에서 버튼을 떼 pointerup 을 못 받은 경우
      dragRef.current = null;
      setMarquee(null);
      return;
    }
    const cur = pz.toContent(e);
    drag.last = cur;
    const slop = CLICK_SLOP / pz.viewRef.current.z;
    if (!drag.moved && Math.hypot(cur.x - drag.start.x, cur.y - drag.start.y) > slop) drag.moved = true;
    if (drag.moved) {
      setMarquee({
        x: Math.min(drag.start.x, cur.x),
        y: Math.min(drag.start.y, cur.y),
        w: Math.abs(cur.x - drag.start.x),
        h: Math.abs(cur.y - drag.start.y),
      });
    }
  }

  function onPointerUp(e: React.PointerEvent) {
    if (pz.endPan(e)) return;
    const drag = dragRef.current;
    dragRef.current = null;
    setMarquee(null);
    pz.svgRef.current?.releasePointerCapture?.(e.pointerId);
    if (!drag) return;

    if (drag.moved) {
      const x1 = Math.min(drag.start.x, drag.last.x);
      const x2 = Math.max(drag.start.x, drag.last.x);
      const y1 = Math.min(drag.start.y, drag.last.y);
      const y2 = Math.max(drag.start.y, drag.last.y);
      const inside = seats
        .filter((s) => s.selectable && s.x >= x1 && s.x <= x2 && s.y >= y1 && s.y <= y2)
        .map((s) => s.key);
      setSelected((prev) => (drag.additive ? new Set([...prev, ...inside]) : new Set(inside)));
    } else if (drag.hitKey) {
      if (drag.additive) toggle(drag.hitKey);
      else setSelected(new Set([drag.hitKey]));
    } else if (!drag.additive) {
      setSelected(new Set());
    }
  }

  return {
    selected,
    toggle,
    select,
    clear,
    marquee,
    svgHandlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp },
  };
}
