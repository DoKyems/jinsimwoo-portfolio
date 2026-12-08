import { tableIds } from '../assignments/rotation.mjs';

// Older reservations and clients retain a primary tableId.
export const reservationTables = (reservation) =>
  [...new Set(reservation?.tableIds || [reservation?.tableId])]
    .filter((id) => tableIds.includes(id))
    .sort((a, b) => a - b);

/**
 * @param {{tableId: number, tableIds?: number[]}} selection
 * @param {number} id
 * @param {boolean} multiple
 */
export function selectReservationTable(selection, id, multiple) {
  if (!tableIds.includes(id)) throw Error('예약 테이블을 선택하세요.');
  if (!multiple) return { tableId: id, tableIds: [id] };
  const previous = reservationTables(selection);
  const selected = previous.includes(id)
    ? previous.length > 1
      ? previous.filter((n) => n !== id)
      : previous
    : [...previous, id].sort((a, b) => a - b);
  // The legacy primary key must always belong to the visible selection.
  return {
    tableId: selected.includes(selection.tableId)
      ? selection.tableId
      : selected[0],
    tableIds: selected,
  };
}

export function selectedReservationTables(body, existing) {
  if (body.tableIds === null) throw Error('예약 테이블을 선택하세요.');
  const ids =
    body.tableIds ??
    (existing?.tableId === body.tableId
      ? reservationTables(existing)
      : [body.tableId]);
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > tableIds.length ||
    ids.some((id) => !tableIds.includes(id)) ||
    !ids.includes(body.tableId)
  )
    throw Error('예약 테이블을 선택하세요.');
  if (
    !body.tableIds &&
    existing &&
    reservationTables(existing).length > 1 &&
    existing.tableId !== body.tableId
  )
    throw Error('여러 테이블 예약입니다. 앱을 새로고침한 뒤 수정하세요.');
  return [...new Set(ids)].sort((a, b) => a - b);
}
