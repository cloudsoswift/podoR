import { useEffect, useRef } from "react";
import { MAX_ROW_NAME_LENGTH } from "@/components/seatmap/core/layoutValidation";
import { rowSeats, sortRowsByScreen } from "@/components/seatmap/core/rowGeometry";
import { NumberDirection, SeatRow } from "@/components/seatmap/core/seatTypes";
import { RowEditorAction, RowEditorState } from "./rowEditorReducer";

interface Props {
  state: RowEditorState;
  dispatch: React.Dispatch<RowEditorAction>;
  // 여러 줄 이름 목록에서 포커스·마우스가 간 줄을 알린다(null = 없음).
  onHighlightRow?: (id: string | null) => void;
}

const field = "w-full rounded-md border border-gray-300 px-2 py-1 text-sm";

/** 한글 등 조합 확정 Enter. Safari 는 isComposing 없이 keyCode 229 로 보낸다. */
function isImeEnter(e: React.KeyboardEvent): boolean {
  return e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229;
}

/**
 * 숫자 입력. 입력 중 빈칸·중간값을 허용하려고 비제어로 두고, 포커스를 잃거나 Enter 일 때 반영한다.
 * 부모는 key 에 줄 id 와 값을 넣어 줄이 바뀌거나 값이 반영되면 새로 만든다. 반영 전에 사라지면
 * (입력 중 다른 줄을 고른 경우) 입력하던 줄에 반영한다 — 새로 고른 줄에 섞이지 않는다.
 */
function NumberInput({
  label,
  value,
  min,
  max,
  onCommit,
}: {
  label: string;
  value: number;
  min: number;
  max?: number;
  onCommit: (v: number) => void;
}) {
  // 아직 반영하지 않은 입력값. 이 입력칸이 사는 동안 같은 줄을 가리키는 onCommit 을 쓴다.
  const pendingRef = useRef<string | null>(null);
  const commitRef = useRef(onCommit);
  useEffect(() => {
    commitRef.current = onCommit;
  });

  function commit() {
    const raw = pendingRef.current;
    pendingRef.current = null;
    if (raw === null) return;
    const n = Number(raw);
    if (raw.trim() === "" || !Number.isFinite(n)) return;
    commitRef.current(Math.min(max ?? Infinity, Math.max(min, n)));
  }

  // 사라질 때 남은 입력을 반영한다.
  useEffect(
    () => () => {
      const raw = pendingRef.current;
      pendingRef.current = null;
      if (raw === null || raw.trim() === "" || !Number.isFinite(Number(raw))) return;
      commitRef.current(Math.min(max ?? Infinity, Math.max(min, Number(raw))));
    },
    [min, max],
  );

  return (
    <label className="block text-xs text-gray-600">
      {label}
      <input
        type="number"
        aria-label={label}
        defaultValue={Math.round(value * 100) / 100}
        min={min}
        max={max}
        onChange={(e) => {
          pendingRef.current = e.target.value;
        }}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
        className={`${field} mt-0.5`}
      />
    </label>
  );
}

/**
 * 여러 줄을 골랐을 때 줄마다 이름 칸을 화면 위→아래 순서로 보여 준다.
 * Enter 는 다음 칸으로(마지막 칸은 포커스를 뺀다), 포커스·마우스가 간 칸의 줄은 캔버스에서 강조한다.
 */
function RowNameList({
  rows,
  dispatch,
  onHighlightRow,
}: {
  rows: SeatRow[];
  dispatch: React.Dispatch<RowEditorAction>;
  onHighlightRow?: (id: string | null) => void;
}) {
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  // 마우스가 올라간 칸이 우선이고, 없으면 포커스한 칸의 줄을 강조한다.
  const focused = useRef<string | null>(null);
  const hovered = useRef<string | null>(null);
  const notify = () => onHighlightRow?.(hovered.current ?? focused.current);

  // 목록이 사라지면(선택 변경) 강조도 지운다.
  useEffect(() => () => onHighlightRow?.(null), [onHighlightRow]);

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>, i: number) {
    if (e.key === "Escape") {
      e.currentTarget.blur();
      return;
    }
    if (e.key !== "Enter" || isImeEnter(e)) return;
    const next = inputs.current[i + 1];
    if (next) next.focus();
    else e.currentTarget.blur();
  }

  return (
    <div className="space-y-2">
      <p className="text-xs text-gray-400">{rows.length}개 줄 선택 · 위에서부터</p>
      {rows.map((r, i) => (
        <input
          key={r.id}
          ref={(el) => {
            inputs.current[i] = el;
          }}
          aria-label={`줄 이름 ${i + 1}`}
          data-row-name-list=""
          maxLength={MAX_ROW_NAME_LENGTH}
          value={r.name}
          placeholder={`${i + 1}번째 줄`}
          onChange={(e) => dispatch({ type: "UPDATE_ROW", id: r.id, patch: { name: e.target.value } })}
          onKeyDown={(e) => handleKeyDown(e, i)}
          onFocus={() => {
            focused.current = r.id;
            notify();
          }}
          onBlur={() => {
            focused.current = null;
            notify();
          }}
          onMouseEnter={() => {
            hovered.current = r.id;
            notify();
          }}
          onMouseLeave={() => {
            hovered.current = null;
            notify();
          }}
          className={`${field} ${r.name.trim() ? "" : "border-amber-400"}`}
        />
      ))}
    </div>
  );
}

/** 좌석 에디터 오른쪽 줄 패널: 저장 좌석 요약 + 선택한 줄의 이름·번호·좌석 수·휨. */
export default function RowPanel({ state, dispatch, onHighlightRow }: Props) {
  const numbered = state.rows.reduce((n, r) => n + rowSeats(r).filter((s) => s.number !== null).length, 0);
  const selected = state.mode === "row" ? state.selectedRowIds : [];
  const row: SeatRow | undefined =
    selected.length === 1 ? state.rows.find((r) => r.id === selected[0]) : undefined;

  const nameRef = useRef<HTMLInputElement>(null);
  // Enter 로 다음 줄로 넘어갈 때는 이름이 있어도 이름 칸에 포커스를 준다.
  const focusNextRef = useRef(false);
  const rowId = row?.id;
  const rowUnnamed = row ? row.name.trim() === "" : false;
  // 이름 없는 줄을 고르면 바로 이름을 입력할 수 있게 포커스를 준다.
  // 이름 있는 줄은 그대로 둔다(Delete 로 줄을 지우는 흐름을 막지 않도록).
  useEffect(() => {
    if (!rowId) return;
    const focus = focusNextRef.current || rowUnnamed;
    focusNextRef.current = false;
    if (!focus) return;
    // 캔버스 pointerdown 에서 선택된 경우, 브라우저가 이어서 보내는 mousedown 이 포커스를 body 로
    // 돌린다. 그 뒤에 포커스하도록 다음 틱으로 미룬다.
    const t = setTimeout(() => nameRef.current?.focus(), 0);
    return () => clearTimeout(t);
    // 이름을 입력하는 동안(rowUnnamed 변화)에는 다시 포커스하지 않는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowId]);

  function handleNameKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (isImeEnter(e)) return;
    if (e.key === "Escape") {
      e.currentTarget.blur(); // 선택은 유지 — 이어서 Delete 등 단축키를 쓸 수 있다.
    } else if (e.key === "Enter" && row) {
      const order = sortRowsByScreen(state.rows);
      const next = order[order.findIndex((r) => r.id === row.id) + 1];
      if (!next) return;
      focusNextRef.current = true;
      dispatch({ type: "SELECT_ROWS", ids: [next.id] });
    }
  }

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-4">
      <h2 className="text-sm font-semibold text-gray-700">
        저장 좌석 {numbered}석 · 줄 {state.rows.length}개
      </h2>

      {row ? (
        <div className="space-y-3">
          <label className="block text-xs text-gray-600">
            줄 이름
            <input
              ref={nameRef}
              aria-label="줄 이름"
              maxLength={MAX_ROW_NAME_LENGTH}
              onKeyDown={handleNameKeyDown}
              value={row.name}
              placeholder="예: A"
              onChange={(e) => dispatch({ type: "UPDATE_ROW", id: row.id, patch: { name: e.target.value } })}
              className={`${field} mt-0.5 ${row.name.trim() ? "" : "border-amber-400"}`}
            />
          </label>
          <NumberInput
            key={`${row.id}:시작 번호:${row.startNumber}`}
            label="시작 번호"
            value={row.startNumber}
            min={0}
            onCommit={(v) =>
              dispatch({ type: "UPDATE_ROW", id: row.id, patch: { startNumber: Math.floor(v) } })
            }
          />
          <label className="block text-xs text-gray-600">
            번호 방향
            <select
              aria-label="번호 방향"
              value={row.numberDirection}
              onChange={(e) =>
                dispatch({
                  type: "UPDATE_ROW",
                  id: row.id,
                  patch: { numberDirection: e.target.value as NumberDirection },
                })
              }
              className={`${field} mt-0.5`}
            >
              <option value="forward">첫 좌석부터</option>
              <option value="reverse">끝 좌석부터</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-xs text-gray-600">
            <input
              type="checkbox"
              aria-label="사용 안 하는 좌석은 번호 건너뛰기"
              checked={row.skipUnavailableNumbers}
              onChange={(e) =>
                dispatch({ type: "UPDATE_ROW", id: row.id, patch: { skipUnavailableNumbers: e.target.checked } })
              }
            />
            사용 안 하는 좌석은 번호 건너뛰기
          </label>
          <NumberInput
            key={`${row.id}:좌석 수:${row.seatCount}`}
            label="좌석 수"
            value={row.seatCount}
            min={1}
            onCommit={(v) => dispatch({ type: "SET_ROW_SEAT_COUNT", id: row.id, seatCount: Math.floor(v) })}
          />
          <NumberInput
            key={`${row.id}:휨 각도:${row.arcAngle}`}
            label="휨 각도"
            value={row.arcAngle}
            min={-180}
            max={180}
            onCommit={(v) => dispatch({ type: "SET_ROW_ARC", id: row.id, arcAngle: v })}
          />
        </div>
      ) : selected.length > 1 ? (
        <RowNameList
          rows={sortRowsByScreen(state.rows.filter((r) => selected.includes(r.id)))}
          dispatch={dispatch}
          onHighlightRow={onHighlightRow}
        />
      ) : (
        <p className="text-xs text-gray-400">
          {state.mode === "row"
              ? "줄을 클릭하면 이름과 번호를 정할 수 있습니다."
              : "좌석을 클릭하거나 드래그해 사용 여부를 정합니다."}
        </p>
      )}
    </div>
  );
}
