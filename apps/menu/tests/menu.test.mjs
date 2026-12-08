import test from "node:test";
import assert from "node:assert/strict";
import {
  initialMenu,
  validateMenu,
  parseBulkMenu,
  parseCategoryNames,
  readPrice,
  detectPhoto,
} from "../shared/menu.mjs";
const item = (extra = {}) => ({
  id: "one",
  categoryId: "category-1",
  name: "테스트 메뉴",
  price: 12000,
  unit: "150g",
  description: "설명",
  photo: null,
  ...extra,
});
test("initial categories preserve all eight requested names and order", () =>
  assert.deepEqual(
    initialMenu().categories.map((c) => c.name),
    ["고기", "요리", "식사", "국산 주류", "Whisky", "Red Wine", "White Wine", "Chanpagne"],
  ));
test("menu without a photo persists as text only", () =>
  assert.equal(validateMenu({ ...initialMenu(), items: [item()] }).items[0].photo, null));
test("menu can reference an uploaded photo", () =>
  assert.equal(
    validateMenu({
      ...initialMenu(),
      items: [item({ photo: "photo-12345678-1234-1234-1234-123456789abc.jpg" })],
    }).items[0].photo,
    "photo-12345678-1234-1234-1234-123456789abc.jpg",
  ));
test("photo references cannot inject arbitrary URLs or paths", () => {
  for (const photo of [
    "https://example.com/x.jpg",
    "../secret",
    "data:text/html,hi",
    "photo-invalid.png",
  ])
    assert.throws(() => validateMenu({ ...initialMenu(), items: [item({ photo })] }));
});
test("duplicate category names are rejected without altering source", () => {
  const source = initialMenu();
  const copy = structuredClone(source);
  assert.throws(() =>
    validateMenu({
      ...source,
      categories: [...source.categories, { id: "other", name: "whisky" }],
    }),
  );
  assert.deepEqual(source, copy);
});
test("removing category requires handling contained menus", () =>
  assert.throws(() =>
    validateMenu({ ...initialMenu(), items: [item({ categoryId: "missing" })] }),
  ));
test("missing names, invalid prices and duplicate IDs are rejected", () => {
  for (const patch of [{ name: "" }, { price: -1 }, { price: 1.2 }, { price: NaN }, { price: 1e9 }])
    assert.throws(() => validateMenu({ ...initialMenu(), items: [item(patch)] }));
  assert.throws(() => validateMenu({ ...initialMenu(), items: [item(), item()] }));
});
test("category bulk entry preserves spaces within names", () =>
  assert.deepEqual(parseCategoryNames("새 요리, Special Wine\n계절 메뉴"), [
    "새 요리",
    "Special Wine",
    "계절 메뉴",
  ]));
test("bulk paste supports pipe separators and grouped won", () => {
  const rows = parseBulkMenu("테스트 A | 25,000 | 150g | 설명\n테스트 B | 0", "category-1", () =>
    crypto.randomUUID(),
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[0].price, 25000);
  assert.equal(rows[1].photo, null);
  assert.equal(rows[1].unit, "");
});
test("spreadsheet tabs work while malformed lines fail the whole paste", () => {
  const rows = parseBulkMenu("A\t12000\t1병\t설명\nB\t8000", "category-2");
  assert.equal(rows[1].price, 8000);
  assert.throws(() => parseBulkMenu("A | 100\nB | 가격미정", "category-1"), /2번째/);
});
test("won input rejects partial numbers, empty values, and overflow", () => {
  assert.equal(readPrice("1,250,000"), 1250000);
  for (const value of ["", "100abc", "12.5", "-1", "9999999999"])
    assert.throws(() => readPrice(value));
});
test("server detects image bytes instead of trusting MIME labels", () => {
  assert.equal(detectPhoto(new Uint8Array([255, 216, 255, 0])).type, "image/jpeg");
  assert.equal(detectPhoto(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])).type, "image/png");
  assert.throws(() => detectPhoto(new TextEncoder().encode("<svg onload=alert(1)>")));
});
