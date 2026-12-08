export const DEFAULT_NAMES = [
  "고기",
  "요리",
  "식사",
  "국산 주류",
  "Whisky",
  "Red Wine",
  "White Wine",
  "Chanpagne",
];
export const MAX_PHOTO_BYTES = 6 * 1024 * 1024;
export function initialMenu() {
  return {
    categories: DEFAULT_NAMES.map((name, i) => ({ id: `category-${i + 1}`, name })),
    items: [],
  };
}
export class MenuError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
function string(value, max, label, required = false) {
  if (typeof value !== "string" || value.trim().length > max || (required && !value.trim()))
    throw new MenuError(`${label}을 확인해 주세요. (최대 ${max}자)`);
  return value.trim();
}
function id(value) {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(value))
    throw new MenuError("항목 정보가 올바르지 않습니다.");
  return value;
}
export function validateMenu(input) {
  if (!input || !Array.isArray(input.categories) || !Array.isArray(input.items))
    throw new MenuError("메뉴 데이터를 확인해 주세요.");
  if (input.categories.length < 1 || input.categories.length > 40)
    throw new MenuError("카테고리는 1~40개까지 등록할 수 있습니다.");
  if (input.items.length > 500) throw new MenuError("메뉴는 500개까지 등록할 수 있습니다.");
  const ids = new Set(),
    names = new Set();
  const categories = input.categories.map((c) => {
    if (!c || typeof c !== "object") throw new MenuError("카테고리를 확인해 주세요.");
    const category = { id: id(c.id), name: string(c.name, 40, "카테고리 이름", true) };
    if (ids.has(category.id) || names.has(category.name.toLocaleLowerCase()))
      throw new MenuError("카테고리 이름이 중복되었습니다.");
    ids.add(category.id);
    names.add(category.name.toLocaleLowerCase());
    return category;
  });
  const itemIds = new Set();
  const items = input.items.map((m) => {
    if (!m || typeof m !== "object") throw new MenuError("메뉴를 확인해 주세요.");
    const key = id(m.id);
    if (itemIds.has(key)) throw new MenuError("중복된 메뉴 항목이 있습니다.");
    itemIds.add(key);
    if (!ids.has(m.categoryId)) throw new MenuError("메뉴의 카테고리를 선택해 주세요.");
    if (!Number.isSafeInteger(m.price) || m.price < 0 || m.price > 999999999)
      throw new MenuError("가격은 0원부터 999,999,999원까지 입력해 주세요.");
    let photo = null;
    if (m.photo !== null && m.photo !== undefined) {
      photo = string(m.photo, 100, "사진 경로", true);
      if (!/^photo-[a-f0-9-]{36}\.(jpg|png|webp)$/.test(photo))
        throw new MenuError("사진 정보를 확인해 주세요.");
    }
    return {
      id: key,
      categoryId: m.categoryId,
      name: string(m.name, 80, "메뉴 이름", true),
      description: string(m.description ?? "", 500, "메뉴 설명"),
      unit: string(m.unit ?? "", 40, "단위"),
      price: m.price,
      photo,
    };
  });
  return { categories, items };
}
export function parseCategoryNames(value) {
  return value
    .split(/[\n,]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}
export function readPrice(value) {
  const cleaned = String(value).replace(/,/g, "").trim();
  if (!/^\d+$/.test(cleaned)) throw new MenuError("가격을 숫자로 입력해 주세요.");
  const price = Number(cleaned);
  if (!Number.isSafeInteger(price) || price > 999999999)
    throw new MenuError("가격은 999,999,999원 이하로 입력해 주세요.");
  return price;
}
export function parseBulkMenu(value, categoryId, idFactory = () => crypto.randomUUID()) {
  const lines = value.split(/\r?\n/).filter((x) => x.trim());
  if (!lines.length) throw new MenuError("추가할 메뉴를 입력해 주세요.");
  if (lines.length > 100) throw new MenuError("한 번에 100개까지 추가해 주세요.");
  return lines.map((line, i) => {
    const fields = line.split(line.includes("\t") ? "\t" : "|").map((x) => x.trim());
    if (fields.length < 2 || fields.length > 4 || !fields[0])
      throw new MenuError(`${i + 1}번째 줄을 확인해 주세요. 메뉴명 | 가격 | 단위 | 설명`);
    let price;
    try {
      price = readPrice(fields[1]);
    } catch {
      throw new MenuError(`${i + 1}번째 줄의 가격을 확인해 주세요.`);
    }
    return {
      id: idFactory(),
      categoryId,
      name: fields[0],
      price,
      unit: fields[2] ?? "",
      description: fields[3] ?? "",
      photo: null,
    };
  });
}
export function detectPhoto(bytes) {
  if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255)
    return { extension: "jpg", type: "image/jpeg" };
  if (bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v))
    return { extension: "png", type: "image/png" };
  if (
    bytes.length >= 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.slice(8, 12)) === "WEBP"
  )
    return { extension: "webp", type: "image/webp" };
  throw new MenuError("JPG, PNG, WebP 사진을 선택해 주세요.");
}
