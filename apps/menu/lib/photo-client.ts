import { desktopEditHeaders } from "@/shared/edit-device.mjs";

export async function preparePhoto(file: File): Promise<Blob> {
  if (!file.size) throw new Error("비어 있는 사진입니다. 다른 사진을 선택해 주세요.");
  if (file.size > 20 * 1024 * 1024) throw new Error("사진은 20MB 이하로 선택해 주세요.");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
    } catch {
      throw new Error("사진을 열 수 없습니다. JPG, PNG 또는 WebP로 저장한 사진을 선택해 주세요.");
    }
    const ratio = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
    if (!Number.isFinite(ratio) || image.naturalWidth < 1 || image.naturalHeight < 1)
      throw new Error("사진을 다시 선택해 주세요.");
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("사진을 처리할 수 없습니다. 다시 시도해 주세요.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("사진을 처리할 수 없습니다."))),
        "image/jpeg",
        0.86,
      ),
    );
    if (blob.size > 6 * 1024 * 1024)
      throw new Error("사진 용량이 너무 큽니다. 더 작은 사진을 선택해 주세요.");
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}
export async function uploadPhoto(file: File): Promise<string> {
  desktopEditHeaders();
  const blob = await preparePhoto(file);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60000);
  let response: Response;
  let data: { id?: string; error?: string };
  try {
    response = await fetch("/api/photos", {
      method: "POST",
      headers: { "Content-Type": blob.type, ...desktopEditHeaders() },
      body: blob,
      signal: controller.signal,
    });
    data = await response.json();
  } catch {
    throw new Error(
      controller.signal.aborted
        ? "사진 업로드가 오래 걸리고 있습니다. 연결을 확인한 뒤 다시 선택해 주세요."
        : "사진을 업로드하지 못했습니다. 인터넷 연결을 확인한 뒤 다시 선택해 주세요.",
    );
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok)
    throw new Error(data.error ?? "사진을 저장하지 못했습니다. 다시 시도해 주세요.");
  if (typeof data.id !== "string" || !data.id)
    throw new Error("사진 저장을 확인하지 못했습니다. 다시 선택해 주세요.");
  return data.id;
}
