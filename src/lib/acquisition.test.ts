import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import type { Sql } from "./db";
import {
  ACQUISITION_STORAGE_KEY,
  acquisitionInput,
  captureFirstTouch,
  clearAcquisition,
  normalizeUtm,
  pendingAcquisition,
  rememberHeardAbout,
  settleAcquisition,
  clearAcquisitionOnSignOut,
} from "./acquisition";
import { recordAcquisitionFor } from "./acquisition.server";

class MemoryStorage {
  data = new Map<string, string>();
  get length() {
    return this.data.size;
  }
  clear() {
    this.data.clear();
  }
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  key(i: number) {
    return [...this.data.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
  setItem(k: string, v: string) {
    this.data.set(k, String(v));
  }
}

test("campaign tags are normalized, limited and stripped of anything personal", () => {
  assert.equal(normalizeUtm("  Google_Business  "), "google_business");
  assert.equal(normalizeUtm("a".repeat(150))?.length, 100);
  assert.equal(normalizeUtm("<script>"), undefined);
  assert.equal(normalizeUtm("mom@example.com"), undefined);
  // LOW-1: no landing path is accepted by the strict schema.
  assert.equal(acquisitionInput.safeParse({ utmSource: "gbp", landingPath: "/player/abc123" }).success, false);
  assert.equal(acquisitionInput.safeParse({}).success, false);
  assert.equal(acquisitionInput.safeParse({ heardAbout: "billboard" }).success, false);
  assert.equal(acquisitionInput.safeParse({ heardAbout: "nextdoor", email: "x" }).success, false);
  assert.equal(acquisitionInput.safeParse({ utmSource: "UPPER" }).success, false);
  assert.equal(acquisitionInput.safeParse({ heardAbout: "nextdoor" }).success, true);
});

test("first touch is kept in first-party storage and never overwritten", () => {
  const storage = new MemoryStorage() as unknown as Storage;
  captureFirstTouch(storage, "https://prospectssports.club/book");
  assert.equal(storage.getItem(ACQUISITION_STORAGE_KEY), null, "no tags, nothing stored");
  captureFirstTouch(
    storage,
    "https://prospectssports.club/book?utm_source=GBP&utm_medium=organic&utm_campaign=new-hours&email=a@b.c",
    new Date("2026-12-11T18:00:00Z"),
  );
  captureFirstTouch(storage, "https://prospectssports.club/?utm_source=facebook");
  rememberHeardAbout(storage, "google_maps");
  rememberHeardAbout(storage, "not-an-option");
  assert.deepEqual(pendingAcquisition(storage), {
    heardAbout: "google_maps",
    utmSource: "gbp",
    utmMedium: "organic",
    utmCampaign: "new-hours",
    firstSeenAt: "2026-12-11T18:00:00.000Z",
  });
  assert.doesNotMatch(storage.getItem(ACQUISITION_STORAGE_KEY) ?? "", /a@b\.c/);
  clearAcquisition(storage);
  assert.equal(pendingAcquisition(storage), null);
});

test("an account saves its own source once, only while new", async () => {
  const db = new PGlite();
  const wrap = (query: PGlite["query"]): Sql => {
    const sql = (async (parts: TemplateStringsArray, ...values: unknown[]) =>
      (await query(parts.reduce((s, p, i) => s + (i ? `$${i}` : "") + p, ""), values)).rows) as Sql;
    sql.query = (async (text: string, values: unknown[] = []) =>
      (await query(text, values)).rows) as Sql["query"];
    sql.transaction = (work) => db.transaction((tx) => work(wrap(tx.query.bind(tx) as PGlite["query"])));
    return sql;
  };
  try {
    for (const name of (await readdir("migrations")).filter((n) => n.endsWith(".sql")).sort())
      await db.exec(await readFile("migrations/" + name, "utf8"));
    const sql = wrap(db.query.bind(db));
    await sql`insert into "user"(id,email,name,"emailVerified","createdAt","updatedAt") values('new','new@example.invalid','QA TEST new',true,now(),now()),('old','old@example.invalid','QA TEST old',true,now()-interval '120 days',now())`;
    assert.deepEqual(
      await recordAcquisitionFor(sql, "new", { heardAbout: "friend_family", utmSource: "nextdoor" }),
      { recorded: true },
    );
    assert.deepEqual(await recordAcquisitionFor(sql, "new", { heardAbout: "other" }), {
      recorded: false,
    });
    assert.deepEqual(await recordAcquisitionFor(sql, "old", { heardAbout: "other" }), {
      recorded: false,
    });
    await assert.rejects(() =>
      recordAcquisitionFor(sql, "new", { heardAbout: "x" } as unknown as never),
    );
    const rows = await sql<Record<string, unknown>>`select * from account_acquisition`;
    assert.equal(rows.length, 1);
    assert.equal(rows[0].user_id, "new");
    assert.equal(rows[0].heard_about, "friend_family");
    assert.equal(rows[0].utm_source, "nextdoor");
    // Database constraints back up server validation.
    await assert.rejects(() => sql`insert into account_acquisition(user_id,utm_source) values('old','Bad Value!')`);
    await assert.rejects(() => sql`insert into account_acquisition(user_id) values('old')`);
  } finally {
    await db.close();
  }
});

test("no landing path is stored, even from a tagged player or team page (LOW-1)", async () => {
  const storage = new MemoryStorage() as unknown as Storage;
  captureFirstTouch(storage, "https://prospectssports.club/player/abc123?utm_source=gbp");
  const stored = storage.getItem(ACQUISITION_STORAGE_KEY) ?? "";
  assert.doesNotMatch(stored, /landing|player|abc123/i);
  const pending = pendingAcquisition(storage);
  assert.equal(pending?.utmSource, "gbp");
  assert.equal(pending && "landingPath" in pending, false);

  const db = new PGlite();
  const wrap = (query: PGlite["query"]): Sql => {
    const sql = (async (parts: TemplateStringsArray, ...values: unknown[]) =>
      (await query(parts.reduce((s, p, i) => s + (i ? `$${i}` : "") + p, ""), values)).rows) as Sql;
    sql.query = (async (text: string, values: unknown[] = []) =>
      (await query(text, values)).rows) as Sql["query"];
    sql.transaction = (work) => db.transaction((tx) => work(wrap(tx.query.bind(tx) as PGlite["query"])));
    return sql;
  };
  try {
    for (const name of (await readdir("migrations")).filter((n) => n.endsWith(".sql")).sort())
      await db.exec(await readFile("migrations/" + name, "utf8"));
    const sql = wrap(db.query.bind(db));
    const columns = await sql<{ column_name: string }>`select column_name from information_schema.columns
      where table_name='account_acquisition' order by column_name`;
    assert.deepEqual(columns.map((c) => c.column_name), [
      "first_seen_at",
      "heard_about",
      "recorded_at",
      "user_id",
      "utm_campaign",
      "utm_medium",
      "utm_source",
    ]);
    await sql`insert into "user"(id,email,name,"emailVerified","createdAt","updatedAt") values('qa','qa@example.invalid','QA TEST',true,now(),now())`;
    assert.deepEqual(await recordAcquisitionFor(sql, "qa", pending!), { recorded: true });
    assert.doesNotMatch(JSON.stringify(await sql`select * from account_acquisition`), /player|abc123/);
  } finally {
    await db.close();
  }
});

test("stored source values are cleared after a successful save or on sign-out", () => {
  const storage = new MemoryStorage() as unknown as Storage;
  // First new account: tagged visit plus sign-up answer.
  captureFirstTouch(storage, "https://prospectssports.club/book?utm_source=gbp&utm_campaign=new-hours");
  rememberHeardAbout(storage, "google_maps");
  assert.ok(pendingAcquisition(storage));
  assert.equal(settleAcquisition(storage, { saved: true }), "cleared");
  assert.equal(storage.getItem(ACQUISITION_STORAGE_KEY), null);
  // A failed save keeps the values for a later visit.
  captureFirstTouch(storage, "https://prospectssports.club/?utm_source=facebook");
  assert.equal(settleAcquisition(storage, { saved: false }), "kept");
  assert.equal(pendingAcquisition(storage)?.utmSource, "facebook");
  // Sign-out clears whatever is left, so the next new account on this browser starts clean.
  clearAcquisitionOnSignOut(storage);
  assert.equal(pendingAcquisition(storage), null);
  assert.equal(settleAcquisition(storage, { saved: true }), "nothing");
  // The next tagged visit after clearing is a fresh first touch.
  captureFirstTouch(storage, "https://prospectssports.club/?utm_source=nextdoor");
  assert.equal(pendingAcquisition(storage)?.utmSource, "nextdoor");
  // A stale entry written by the earlier preview build (with landingPath) drops the path.
  storage.setItem(
    ACQUISITION_STORAGE_KEY,
    JSON.stringify({ utmSource: "gbp", landingPath: "/player/abc123", savedAt: new Date().toISOString() }),
  );
  assert.deepEqual(pendingAcquisition(storage), { utmSource: "gbp" });
});
