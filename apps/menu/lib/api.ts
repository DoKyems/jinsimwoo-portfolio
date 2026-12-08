import { MenuError } from "../shared/menu.mjs";
import { canEditRequest, DESKTOP_EDIT_MESSAGE } from "../shared/edit-device.mjs";
export function json(value: unknown, status = 200) {
  return Response.json(value, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}
export function failure(error: unknown) {
  if (error instanceof MenuError) return json({ error: error.message }, error.status);
  console.error("Menu storage request failed", error);
  return json(
    {
      error: "저장소 연결에 문제가 생겼습니다. 입력 내용은 유지됩니다. 잠시 후 다시 시도해 주세요.",
    },
    503,
  );
}
export function checkWrite(request: Request) {
  const origin = request.headers.get("origin");
  if (
    request.headers.get("X-Menu-Request") !== "1" ||
    (origin && origin !== new URL(request.url).origin)
  )
    throw new MenuError("앱에서 다시 시도해 주세요.", 403);
  if (!canEditRequest(request.headers)) throw new MenuError(DESKTOP_EDIT_MESSAGE, 403);
}
export async function readJson(request: Request) {
  if (!request.headers.get("content-type")?.includes("application/json"))
    throw new MenuError("요청 형식이 올바르지 않습니다.", 415);
  // Read a bounded stream rather than buffering arbitrarily large request bodies.
  const reader = request.body?.getReader();
  if (!reader) throw new MenuError("저장할 메뉴가 없습니다.");
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > 1800000) {
      await reader.cancel();
      throw new MenuError("메뉴 데이터가 너무 큽니다.", 413);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new MenuError("저장할 메뉴를 확인해 주세요.");
  }
}
