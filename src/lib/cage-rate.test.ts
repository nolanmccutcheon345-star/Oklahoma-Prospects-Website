import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
import type { Sql } from "./db";
import { cageLineCents, halfHourPriceFromExtraJson, validHalfHourPrice } from "./cage-rate";
import { buildPublicCatalog, loadServices } from "./ops";
import { quoteCages } from "./pay";
import { approvedProducts } from "./commerce/catalog";
import { calculateQuote, type Product } from "./commerce/contracts";
import { serviceInput } from "./ops-contracts";
import { catalogFixture } from "./testing/catalog-fixture";

test("cage line math: 30-minute price replaces only the 30-minute pro-rated amount", () => {
  assert.equal(cageLineCents(30, 30, 20), 2000);
  assert.equal(cageLineCents(30, 60, 20), 3000);
  assert.equal(cageLineCents(30, 90, 20), 4500);
  assert.equal(cageLineCents(30, 120, 20), 6000);
  assert.equal(cageLineCents(30, 180, 20), 9000);
  // Unset, zero, negative or malformed 30-minute prices keep the previous pro-rating.
  for (const half of [undefined, null, 0, -5, Number.NaN, 20.001])
    assert.equal(cageLineCents(30, 30, half as number | null | undefined), 1500);
  assert.equal(cageLineCents(52.5, 30), 2625);
  assert.ok(Number.isNaN(cageLineCents(Number.NaN, 30, 20)));
  assert.ok(Number.isNaN(cageLineCents(30, 0, 20)));
});

test("30-minute price is read defensively from cage extra data", () => {
  assert.equal(halfHourPriceFromExtraJson('{"unit":"/ hour","halfHourPrice":20}'), 20);
  assert.equal(halfHourPriceFromExtraJson('{"halfHourPrice":"19.5"}'), 19.5);
  for (const raw of ["", "{", "[]", "null", '{"halfHourPrice":0}', '{"halfHourPrice":"x"}', undefined])
    assert.equal(halfHourPriceFromExtraJson(raw), undefined);
  assert.equal(validHalfHourPrice(20), 20);
  assert.equal(serviceInput.shape.halfHourPrice.parse(20), 20);
  assert.equal(serviceInput.shape.halfHourPrice.parse(null), null);
  assert.equal(serviceInput.shape.halfHourPrice.parse(undefined), undefined);
  assert.throws(() => serviceInput.shape.halfHourPrice.parse(20.001));
  assert.throws(() => serviceInput.shape.halfHourPrice.parse(-1));
});

async function repricedDatabase(withHalfHour: boolean) {
  const db = new PGlite();
  for (const name of (await readdir("migrations")).filter((n) => n.endsWith(".sql")).sort())
    await db.exec(await readFile(`migrations/${name}`, "utf8"));
  const sql = (async (parts: TemplateStringsArray, ...values: unknown[]) =>
    (await db.query(parts.reduce((s, p, i) => s + (i ? `$${i}` : "") + p, ""), values))
      .rows) as Sql;
  // Synthetic owner edit equivalent to Office -> Services & Pricing (test database only).
  const extra = JSON.stringify({ unit: "/ hour", lanes: "", ...(withHalfHour ? { halfHourPrice: 20 } : {}) });
  await sql`update club_services set price=30, extra_json=${extra} where id='individual'`;
  await sql`update club_services set price=70 where id in ('team','field')`;
  const catalog = buildPublicCatalog(await loadServices(sql));
  const products = approvedProducts(
    await sql<Product & { extra_json: string | null }>`select id,kind,name,price,minutes,credits,remote,expires_days,hours,discipline,active,extra_json from club_services where active = true`,
  );
  await db.close();
  return { catalog, products };
}

function serverQuote(products: Product[], laneIds: string[], duration: number, household: boolean) {
  const product = products.find((p) => p.id === "individual")!;
  return calculateQuote(
    {
      requestId: "00000000-0000-4000-8000-000000000001",
      productId: "individual",
      kind: "cage",
      laneIds,
      duration,
      household,
      athleteCount: household ? 1 : 5,
      consent: false,
      name: "QA TEST",
      email: "qa-test@example.com",
    },
    product,
    false,
    products,
  ).totalCents;
}

test("repriced catalog: $30/hr, 30 min $20, team and field $70; browser and server agree", async () => {
  const { catalog, products } = await repricedDatabase(true);
  assert.equal(catalog.cages.find((c) => c.id === "individual")?.halfHourPrice, 20);
  assert.equal(catalog.cages.find((c) => c.id === "team")?.halfHourPrice, undefined);
  assert.equal(products.find((p) => p.id === "individual")?.half_hour_price, 20);
  assert.equal(products.find((p) => p.id === "team")?.half_hour_price, undefined);
  assert.equal("extra_json" in products.find((p) => p.id === "individual")!, false);
  const quote = (laneIds: string[], minutes: number, use: "household" | "team") =>
    quoteCages(catalog, { rate: use === "team" ? "team" : "individual", laneIds, minutes, use })!.price;
  assert.equal(quote(["1"], 30, "household"), 20);
  assert.equal(quote(["1"], 60, "household"), 30);
  assert.equal(quote(["1"], 90, "household"), 45);
  assert.equal(quote(["1"], 120, "household"), 60);
  assert.equal(quote(["1"], 30, "team"), 35);
  assert.equal(quote(["1"], 60, "team"), 70);
  assert.equal(quote(["3-4"], 30, "household"), 35);
  assert.equal(quote(["1", "2"], 30, "household"), 40);
  assert.match(
    quoteCages(catalog, { rate: "individual", laneIds: ["1"], minutes: 30, use: "household" })!.lines[0].label,
    /30-min rate/,
  );
  for (const minutes of [30, 60, 90, 120, 150, 180])
    for (const [laneIds, use] of [
      [["1"], "household"],
      [["1", "2"], "household"],
      [["6", "3-4"], "household"],
      [["1"], "team"],
      [["1", "2", "5"], "team"],
    ] as const) {
      const browser = Math.round(quote([...laneIds], minutes, use) * 100);
      assert.equal(serverQuote(products, [...laneIds], minutes, use === "household"), browser, `${laneIds}:${minutes}:${use}`);
    }
  assert.equal(serverQuote(products, ["1"], 30, true), 2000);
  assert.equal(serverQuote(products, ["1"], 90, true), 4500);
  assert.equal(serverQuote(products, ["1"], 30, false), 3500);
});

test("without a 30-minute price, cage quotes are unchanged pro-rating", async () => {
  const { catalog, products } = await repricedDatabase(false);
  assert.equal(catalog.cages.find((c) => c.id === "individual")?.halfHourPrice, undefined);
  assert.equal(quoteCages(catalog, { rate: "individual", laneIds: ["1"], minutes: 30, use: "household" })!.price, 15);
  assert.equal(serverQuote(products, ["1"], 30, true), 1500);
  // Seeded fixture (no owner edits) keeps its historical amounts.
  const seeded = await catalogFixture();
  assert.equal(quoteCages(seeded, { rate: "individual", laneIds: ["1"], minutes: 30 })?.price, 26.25);
});
