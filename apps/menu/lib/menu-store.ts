import { env } from "cloudflare:workers";
import { initialMenu, MenuError, validateMenu } from "../shared/menu.mjs";
import type { MenuData, MenuSnapshot } from "./menu-types";
export function db() {
  if (!env.DB)
    throw new MenuError("메뉴 저장소에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.", 503);
  return env.DB;
}
export function bucket() {
  if (!env.BUCKET)
    throw new MenuError("사진 저장소에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.", 503);
  return env.BUCKET;
}
async function initialize() {
  await db()
    .prepare("INSERT OR IGNORE INTO menu_catalog (id, revision, payload) VALUES ('main', 0, ?)")
    .bind(JSON.stringify(initialMenu()))
    .run();
}
export async function getMenu(): Promise<MenuSnapshot> {
  const query = db().prepare("SELECT revision, payload FROM menu_catalog WHERE id = 'main'");
  let row = await query.first<{ revision: number; payload: string }>();
  if (!row) {
    await initialize();
    // Read back the stored catalog in case another request initialized it first.
    row = await query.first<{ revision: number; payload: string }>();
  }
  if (!row) throw new MenuError("메뉴를 불러오지 못했습니다. 다시 시도해 주세요.", 503);
  return { ...JSON.parse(row.payload), revision: row.revision };
}
export async function saveMenu(input: unknown, revision: unknown): Promise<MenuSnapshot> {
  if (!Number.isSafeInteger(revision) || Number(revision) < 0)
    throw new MenuError("메뉴 버전이 올바르지 않습니다.");
  const value = validateMenu(input) as MenuData;
  const photos = [...new Set(value.items.flatMap((m) => (m.photo ? [m.photo] : [])))];
  // Check uploaded object references before publishing; only this app's keys are accepted.
  for (let start = 0; start < photos.length; start += 50) {
    const part = photos.slice(start, start + 50);
    const found = await db()
      .prepare(`SELECT id FROM menu_photos WHERE id IN (${part.map(() => "?").join(",")})`)
      .bind(...part)
      .all<{ id: string }>();
    if (found.results.length !== part.length)
      throw new MenuError("아직 업로드되지 않은 사진이 있습니다. 사진을 다시 선택해 주세요.");
  }
  const payload = JSON.stringify(value);
  const result = await db()
    .prepare(`UPDATE menu_catalog SET payload = ?, revision = revision + 1
    WHERE id = 'main' AND revision = ? AND NOT EXISTS (
      SELECT 1 FROM json_each(?, '$.items') AS item
      WHERE json_extract(item.value, '$.photo') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM menu_photos WHERE id = json_extract(item.value, '$.photo'))
    )`)
    .bind(payload, revision, payload)
    .run();
  if (result.meta.changes !== 1)
    throw new MenuError(
      "다른 기기에서 메뉴가 변경되었습니다. 입력 내용은 유지됩니다. 최신 메뉴를 확인한 후 다시 반영해 주세요.",
      409,
    );
  return { ...value, revision: Number(revision) + 1 };
}
export async function cleanUnusedPhotos() {
  // A week allows unfinished drafts to reuse uploads. The DB guard and save guard
  // serialize reference checks, so concurrent saves cannot publish removed photos.
  const removed = await db()
    .prepare(`DELETE FROM menu_photos WHERE id IN (
    SELECT photo.id FROM menu_photos AS photo WHERE photo.created_at < ?
    AND NOT EXISTS (SELECT 1 FROM menu_catalog, json_each(menu_catalog.payload, '$.items') AS item
      WHERE json_extract(item.value, '$.photo') = photo.id)
    LIMIT 25
  ) RETURNING id`)
    .bind(Date.now() - 7 * 24 * 60 * 60 * 1000)
    .all<{ id: string }>();
  if (removed.results.length) await bucket().delete(removed.results.map((photo) => photo.id));
}
