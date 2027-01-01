import test from "node:test";
import assert from "node:assert/strict";
import { shopImageResponse } from "./images.server";
import type { Sql } from "../db";

test("shopImageResponse returns 404 instead of the original when a public image resize fails", async () => {
  const fakeSql = (async () => [
    {
      png_base64: Buffer.from("not-a-valid-png-bytes").toString("base64"),
      published: true,
      coming_soon: false,
      sample_approved: true,
      archived: false,
      image_approved: true,
    },
  ]) as unknown as Sql;
  for (const width of [200, 600, 900, undefined, 1600]) {
    const res = await shopImageResponse(
      fakeSql,
      "c2bda6ad-7767-4dfe-9629-a5699306d15a",
      null,
      width,
    );
    assert.equal(res.status, 404, `width ${String(width)}`);
    assert.equal(await res.text(), "Image unavailable");
    assert.equal(res.headers.get("cache-control"), "private, no-store");
  }
});

test("shopImageResponse returns 404 instead of 500 when image payload is empty", async () => {
  const fakeSql = (async () => [
    {
      png_base64: "",
      published: true,
      coming_soon: false,
      sample_approved: true,
      archived: false,
      image_approved: true,
    },
  ]) as unknown as Sql;
  const res = await shopImageResponse(fakeSql, "c2bda6ad-7767-4dfe-9629-a5699306d15a", null, 600);
  assert.equal(res.status, 404);
});

const imageId = "c2bda6ad-7767-4dfe-9629-a5699306d15a";

// Synthetic in-memory database; never connects to a real database.
function syntheticSql(content: Buffer, published: boolean): Sql {
  const run = async (text: string, values: unknown[] = []): Promise<unknown[]> => {
    if (text.includes("select i.png_base64"))
      return [
        {
          png_base64: content.toString("base64"),
          published,
          coming_soon: false,
          sample_approved: true,
          archived: false,
          image_approved: true,
        },
      ];
    if (text.includes('from "user"')) {
      const id = String(values[0]);
      return ["owner", "parent"].includes(id)
        ? [{ id, email: id + "@example.invalid", name: id, emailVerified: true, disabledAt: null }]
        : [];
    }
    if (text.startsWith("select role,family_id"))
      return [
        {
          role: values[0] === "owner" ? "admin" : "parent",
          family_id: "fam",
          player_name: "",
          name: String(values[0]),
        },
      ];
    if (text.startsWith("select email from owner_grants"))
      return [{ email: "owner@example.invalid" }];
    if (text.includes("as inactive")) return [{ inactive: false }];
    return [];
  };
  const sql = ((parts: TemplateStringsArray, ...values: unknown[]) =>
    run(
      parts.reduce((s, p, i) => s + (i ? `$${i}` : "") + p, ""),
      values,
    )) as Sql;
  sql.query = run as Sql["query"];
  sql.transaction = (work) => work(sql);
  return sql;
}

test("shopImageResponse still resizes valid public images", async () => {
  const sharp = (await import("sharp")).default;
  const png = await sharp({
    create: { width: 1000, height: 1000, channels: 3, background: "#ffffff" },
  })
    .png()
    .toBuffer();
  const res = await shopImageResponse(syntheticSql(png, true), imageId, null);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "image/png");
  assert.equal(
    res.headers.get("cache-control"),
    "public, max-age=86400, stale-while-revalidate=604800",
  );
  assert.equal((await sharp(Buffer.from(await res.arrayBuffer())).metadata()).width, 900);
});

test("shopImageResponse preserves private image behavior for the owner when resize fails", async () => {
  const content = Buffer.from("not-a-valid-png-bytes");
  const sql = syntheticSql(content, false);
  for (const width of [600, undefined]) {
    const res = await shopImageResponse(sql, imageId, "owner", width);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), content);
  }
  const empty = await shopImageResponse(
    syntheticSql(Buffer.alloc(0), false),
    imageId,
    "owner",
    600,
  );
  assert.equal(empty.status, 404);
});

test("shopImageResponse denies private images to anonymous users and parents", async () => {
  const sharp = (await import("sharp")).default;
  const png = await sharp({ create: { width: 10, height: 10, channels: 3, background: "#ffffff" } })
    .png()
    .toBuffer();
  for (const content of [Buffer.from("not-a-valid-png-bytes"), png, Buffer.alloc(0)]) {
    for (const user of [null, "parent"]) {
      const res = await shopImageResponse(syntheticSql(content, false), imageId, user, 600);
      assert.equal(res.status, 404);
      assert.equal(await res.text(), "Image unavailable");
      assert.equal(res.headers.get("cache-control"), "private, no-store");
    }
  }
});
