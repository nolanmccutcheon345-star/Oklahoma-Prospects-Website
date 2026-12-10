import assert from "node:assert/strict";
import test from "node:test";
import { CLUB } from "./club";
import { getClubStatus } from "./hours";
import { LOCAL_BUSINESS_JSONLD } from "./local-business";
import { closingMinutes, facilityHoursForDay, openingMinutes, slotsFor } from "./scheduling";

// Facility hours (Central): Mon–Fri 10 AM–9 PM, Sat 10 AM–8 PM, Sun 12–8 PM.
test("facility hours are one table shared by slots, status chip, copy and schema.org", () => {
  assert.deepEqual(facilityHoursForDay(1), { open: 600, close: 1260 });
  assert.deepEqual(facilityHoursForDay(6), { open: 600, close: 1200 });
  assert.deepEqual(facilityHoursForDay(0), { open: 720, close: 1200 });
  assert.equal(openingMinutes("2026-12-14"), 600); // Monday
  assert.equal(closingMinutes("2026-12-14"), 1260);
  const now = new Date("2026-12-10T12:00:00Z"); // before every date below
  const mon = slotsFor("2026-12-14", 60, now);
  assert.equal(mon[0].value, "10:00");
  assert.equal(mon.at(-1)?.value, "20:00");
  assert.equal(slotsFor("2026-12-19", 60, now).at(-1)?.value, "19:00");
  assert.equal(slotsFor("2026-12-20", 60, now)[0].value, "12:00");
  assert.match(CLUB.hoursWeekday, /10 AM–9 PM/);
  assert.match(CLUB.hoursWeekend, /Sat 10 AM–8 PM · Sun 12–8 PM/);
  const spec = LOCAL_BUSINESS_JSONLD.openingHoursSpecification;
  assert.deepEqual(spec.map((s) => [s.dayOfWeek.join(","), s.opens, s.closes]), [
    ["Monday,Tuesday,Wednesday,Thursday,Friday", "10:00", "21:00"],
    ["Saturday", "10:00", "20:00"],
    ["Sunday", "12:00", "20:00"],
  ]);
});
test("club status chip follows the shared hours", () => {
  // Thu 2026-12-10 10:30 AM CST = 16:30Z
  assert.deepEqual(getClubStatus(new Date("2026-12-10T16:30:00Z")), { open: true, label: "Booking hours", detail: "Booking hours · until 9 PM" });
  // Thu 9:30 PM CST = Fri 03:30Z
  assert.equal(getClubStatus(new Date("2026-12-11T03:30:00Z")).detail, "Opens tomorrow at 10 AM");
  // Fri 9:30 PM → Saturday
  assert.equal(getClubStatus(new Date("2026-12-12T03:30:00Z")).detail, "Opens Saturday at 10 AM");
  // Sat 9 PM → Sunday 12 PM
  assert.equal(getClubStatus(new Date("2026-12-13T03:00:00Z")).detail, "Opens Sunday at 12 PM");
  // Sun 8:30 PM → Monday
  assert.equal(getClubStatus(new Date("2026-12-14T02:30:00Z")).detail, "Opens Monday at 10 AM");
  // Sun 11 AM → today at 12 PM
  assert.equal(getClubStatus(new Date("2026-12-13T17:00:00Z")).detail, "Opens today at 12 PM");
});
