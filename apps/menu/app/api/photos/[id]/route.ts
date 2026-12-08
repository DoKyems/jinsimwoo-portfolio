import { bucket } from "@/lib/menu-store";
import { failure, json } from "@/lib/api";
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!/^photo-[a-f0-9-]{36}\.(jpg|png|webp)$/.test(id))
      return json({ error: "사진을 찾을 수 없습니다." }, 404);
    const object = await bucket().get(id);
    if (!object) return json({ error: "사진을 찾을 수 없습니다." }, 404);
    return new Response(object.body, {
      headers: {
        "Content-Type": object.httpMetadata?.contentType ?? "image/jpeg",
        "Cache-Control": "public, max-age=31536000, immutable",
        ETag: object.httpEtag,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'",
      },
    });
  } catch (error) {
    return failure(error);
  }
}
