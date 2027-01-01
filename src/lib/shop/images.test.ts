import test from "node:test";
import assert from "node:assert/strict";
import { shopImageResponse } from "./images.server";
import type { Sql } from "../db";

test("shopImageResponse falls back cleanly instead of throwing 500 when sharp resize fails", async () => {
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
  const res = await shopImageResponse(fakeSql, "c2bda6ad-7767-4dfe-9629-a5699306d15a", null, 600);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "image/png");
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
