import { bucket, cleanUnusedPhotos, db } from "@/lib/menu-store";
import { checkWrite, failure, json } from "@/lib/api";
import { detectPhoto, MAX_PHOTO_BYTES, MenuError } from "@/shared/menu.mjs";
export async function POST(request: Request) {
  try {
    checkWrite(request);
    const reader = request.body?.getReader();
    if (!reader) throw new MenuError("사진을 선택해 주세요.");
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_PHOTO_BYTES) {
        await reader.cancel();
        throw new MenuError("사진은 6MB 이하로 선택해 주세요.", 413);
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const format = detectPhoto(bytes);
    const id = `photo-${crypto.randomUUID()}.${format.extension}`;
    await cleanUnusedPhotos();
    const reservation = await db()
      .prepare(
        "INSERT INTO menu_photos (id, content_type, size, created_at) SELECT ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM menu_photos) < 2000",
      )
      .bind(id, format.type, size, Date.now())
      .run();
    if (reservation.meta.changes !== 1)
      throw new MenuError(
        "사진 저장 공간이 가득 찼습니다. 사용하지 않는 사진은 7일 후 다음 업로드 때 정리됩니다.",
        413,
      );
    try {
      await bucket().put(id, bytes, {
        httpMetadata: {
          contentType: format.type,
          cacheControl: "public, max-age=31536000, immutable",
        },
      });
    } catch (error) {
      await db().prepare("DELETE FROM menu_photos WHERE id = ?").bind(id).run();
      throw error;
    }
    return json({ id }, 201);
  } catch (error) {
    return failure(error);
  }
}
