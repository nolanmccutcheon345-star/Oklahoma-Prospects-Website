import assert from "node:assert/strict";
import test from "node:test";
import { FACILITY_GEO, GOOGLE_PLACE_ID, LINKS, SERVICE_AREA } from "./club";
import { LOCAL_BUSINESS_JSONLD } from "./local-business";

test("Google review link opens the verified Business Profile review form directly", () => {
  assert.match(GOOGLE_PLACE_ID, /^ChIJ[\w-]{20,}$/);
  assert.equal(
    LINKS.googleReview,
    `https://search.google.com/local/writereview?placeid=${GOOGLE_PLACE_ID}`,
  );
  assert.doesNotMatch(LINKS.googleReview, /maps\/search/);
});

test("LocalBusiness JSON-LD carries geo, map, service area and profile without self-rated stars", () => {
  const ld = LOCAL_BUSINESS_JSONLD as Record<string, unknown>;
  assert.deepEqual(ld.geo, {
    "@type": "GeoCoordinates",
    latitude: FACILITY_GEO.latitude,
    longitude: FACILITY_GEO.longitude,
  });
  // 3804 S Elm Pl, Broken Arrow (Census + OSM geocoders).
  assert.ok(Math.abs(FACILITY_GEO.latitude - 36.0153) < 0.001);
  assert.ok(Math.abs(FACILITY_GEO.longitude + 95.7975) < 0.001);
  assert.equal(ld.hasMap, LINKS.googleProfile);
  assert.deepEqual(
    (ld.areaServed as { name: string }[]).map((a) => a.name),
    [...SERVICE_AREA],
  );
  assert.deepEqual(SERVICE_AREA, ["Broken Arrow", "Tulsa", "Bixby", "Owasso", "Jenks"]);
  assert.ok((ld.sameAs as string[]).includes(LINKS.googleProfile));
  assert.equal("aggregateRating" in ld, false);
  assert.equal("review" in ld, false);
});
