import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import ts from "typescript";
import * as menu from "../shared/menu.mjs";

const storeUrl = new URL("../lib/menu-store.ts", import.meta.url);
const compiled = ts.transpileModule(readFileSync(storeUrl, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const evaluateStore = compileFunction(compiled, ["require", "exports"], {
  filename: storeUrl.pathname,
});

function loadStore(database) {
  const exports = {};
  evaluateStore((specifier) => {
    if (specifier === "cloudflare:workers") return { env: { DB: database } };
    if (specifier === "../shared/menu.mjs") return menu;
    throw new Error(`Unexpected dependency: ${specifier}`);
  }, exports);
  return exports;
}

function catalogRow(revision = 5) {
  return {
    revision,
    payload: JSON.stringify({
      ...menu.initialMenu(),
      items: [
        {
          id: "saved-item",
          categoryId: "category-1",
          name: "저장된 메뉴",
          price: 25000,
          unit: "130g",
          description: "저장된 설명",
          photo: null,
        },
      ],
    }),
  };
}

function fakeCatalog(initialRow = null, hooks = {}) {
  let row = initialRow;
  const operations = [];
  let reads = 0;
  const state = {
    operations,
    setRow(next) {
      row = next;
    },
    prepare(sql) {
      let values = [];
      return {
        bind(...bound) {
          values = bound;
          return this;
        },
        async first() {
          assert.match(sql, /^SELECT revision, payload FROM menu_catalog\b/);
          operations.push("read");
          reads += 1;
          await hooks.beforeRead?.(reads, state);
          return row ? { ...row } : null;
        },
        async run() {
          assert.match(sql, /^INSERT OR IGNORE INTO menu_catalog\b/);
          operations.push("initialize");
          await hooks.beforeInitialize?.(state);
          if (!row && !hooks.skipInsert) row = { revision: 0, payload: values[0] };
          return { success: true };
        },
      };
    },
  };
  return state;
}

test("existing menu GET performs one SELECT and no writes, including repeated reads", async () => {
  const firstRow = catalogRow();
  const database = fakeCatalog(firstRow);
  const { getMenu } = loadStore(database);

  assert.deepEqual(await getMenu(), { ...JSON.parse(firstRow.payload), revision: firstRow.revision });
  assert.deepEqual(database.operations, ["read"]);

  const updatedRow = catalogRow(6);
  const updatedPayload = JSON.parse(updatedRow.payload);
  updatedPayload.items[0].price = 30000;
  updatedRow.payload = JSON.stringify(updatedPayload);
  database.setRow(updatedRow);

  assert.deepEqual(await getMenu(), { ...updatedPayload, revision: 6 });
  assert.deepEqual(database.operations, ["read", "read"]);
});

test("missing menu initializes once and reads back the stored initial catalog", async () => {
  const database = fakeCatalog();
  const { getMenu } = loadStore(database);

  assert.deepEqual(await getMenu(), { ...menu.initialMenu(), revision: 0 });
  assert.deepEqual(database.operations, ["read", "initialize", "read"]);

  await getMenu();
  assert.deepEqual(database.operations, ["read", "initialize", "read", "read"]);
});

test("concurrent initialization returns the winning request's catalog and revision", async () => {
  const winner = catalogRow(9);
  const database = fakeCatalog(null, {
    beforeInitialize(state) {
      // Another request committed after our missing-row read but before INSERT OR IGNORE.
      state.setRow(winner);
    },
  });
  const { getMenu } = loadStore(database);

  assert.deepEqual(await getMenu(), { ...JSON.parse(winner.payload), revision: 9 });
  assert.deepEqual(database.operations, ["read", "initialize", "read"]);
});

test("a menu still missing after initialization returns the existing 503 error", async () => {
  const database = fakeCatalog(null, { skipInsert: true });
  const { getMenu } = loadStore(database);

  await assert.rejects(getMenu(), (error) => error instanceof menu.MenuError && error.status === 503);
  assert.deepEqual(database.operations, ["read", "initialize", "read"]);
});

test("database failures propagate without substituting a default catalog", async (t) => {
  const cases = [
    {
      name: "initial read failure does not attempt initialization",
      operations: ["read"],
      hooks: (error) => ({ beforeRead() { throw error; } }),
    },
    {
      name: "initialization failure is not hidden",
      operations: ["read", "initialize"],
      hooks: (error) => ({ beforeInitialize() { throw error; } }),
    },
    {
      name: "read-back failure is not hidden",
      operations: ["read", "initialize", "read"],
      hooks: (error) => ({ beforeRead(count) { if (count === 2) throw error; } }),
    },
  ];
  for (const scenario of cases) {
    await t.test(scenario.name, async () => {
      const databaseError = new Error("D1 unavailable");
      const database = fakeCatalog(null, scenario.hooks(databaseError));
      const { getMenu } = loadStore(database);

      await assert.rejects(getMenu(), (error) => error === databaseError);
      assert.deepEqual(database.operations, scenario.operations);
    });
  }
});

test("missing DB binding keeps the existing storage-unavailable error", async () => {
  const { getMenu } = loadStore(undefined);
  await assert.rejects(getMenu(), (error) => error instanceof menu.MenuError && error.status === 503);
});

test("malformed stored JSON is rejected without overwriting the catalog", async () => {
  const database = fakeCatalog({ revision: 5, payload: "invalid-json" });
  const { getMenu } = loadStore(database);

  await assert.rejects(getMenu(), SyntaxError);
  assert.deepEqual(database.operations, ["read"]);
});
