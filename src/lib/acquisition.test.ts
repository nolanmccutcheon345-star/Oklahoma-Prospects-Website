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
  normalizeLandingPath,
  normalizeUtm,
  pendingAcquisition,
  rememberHeardAbout,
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
  assert.equal(normalizeLandingPath("/book?email=x@example.com#top"), "/book");
  assert.equal(normalizeLandingPath("https://evil.example/"), undefined);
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
    landingPath: "/book",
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
