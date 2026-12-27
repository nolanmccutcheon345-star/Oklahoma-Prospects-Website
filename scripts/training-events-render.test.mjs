import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, writeFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { JSDOM } from "jsdom";
test("camp registration UI, calendar, and admin event editor use authoritative data", async () => {
  const previousFormData = globalThis.FormData;
  const dom = new JSDOM('<div id="root"></div>', { url: "https://fixture.invalid/events" });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    FormData: dom.window.FormData,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  dom.window.HTMLElement.prototype.scrollIntoView = () => {};
  const { act, createElement } = await import("react"),
    { createRoot } = await import("react-dom/client");
  const event = {
    id: "11111111-1111-4111-8111-111111111111",
    revision: 1,
    name: "Summer Skills Clinic",
    type: "clinic",
    sport: "Both",
    description: "Development clinic for players.",
    priceCents: 4567,
    location: "Prospects",
    sessions: [{ date: "2030-06-01", start: "10:00", end: "12:00" }],
    operationalSessions: [
      {
        originalDate: "2030-06-01",
        date: "2030-06-03",
        start: "10:00",
        end: "12:00",
        location: "Current facility",
        status: "confirmed",
      },
    ],
    additionalSessions: [],
    coachIds: ["coach"],
    coaches: [{ id: "coach", name: "Assigned Coach" }],
    capacity: 20,
    status: "published",
    policy: "Office approved cancellation policy.",
  };
  const fixture = {
    events: [event],
    family: {
      players: [{ id: "player", name: "Linked Player", birthDate: "2018-06-03" }],
      registrations: [],
      operationalEnrollments: [],
    },
    calls: [],
    saved: [],
  };
  globalThis.__eventsFixture = fixture;
  const mocks = {
    "@/lib/thanksgiving-camp-api": `export const createThanksgivingDrafts=async()=>({created:true});`,
    "@/lib/coordinator/organization-events-api": `export const getPublicOperationalEvents=async()=>globalThis.__eventsFixture.operationalPromise ?? [{id:"unpriced",name:"Office enrolled camp",description:"Public office camp",sessions:[]}];`,
    "@/lib/portal-api": `export const createAthlete=async({data})=>{globalThis.__eventsFixture.created=data;return {id:"new-athlete"};};`,
    "@tanstack/react-router": `import React from 'react';export const createFileRoute=()=>()=>({});export const Link=({children,to,...p})=>React.createElement('a',{href:to},children);`,
    "@/lib/auth/use-current-user": `export const useCurrentUser=()=>({id:'parent',displayName:'Parent',primaryEmail:'parent@example.invalid'});`,
    "@/components/commerce/square-card": `import React from 'react';export const SquareCard=({amountCents})=>React.createElement('p',null,'Secure payment '+amountCents);`,
    "@/lib/commerce/api": `export const submitSquarePayment=async()=>({});export const getCheckoutContext=async()=>{globalThis.__eventsFixture.squareReads++;return {square:null}};`,
    "@/lib/commerce/portal-api": `export const getFamilyBilling=async()=>globalThis.__eventsFixture.billingPromise ?? globalThis.__eventsFixture.billing;export const getBillingHistoryPage=async()=>({});export const claimPurchases=async()=>({});export const stopAutoRenew=async()=>({});export const resumeMembership=async()=>({});export const savePaymentCard=async()=>({});export const askForPause=async()=>({});export const getRefundPreview=async()=>({});export const requestRefund=async()=>({});export const checkInBooking=async()=>({});`,
    "./saved-methods": `export const SavedMethods=()=>null;`,
    "./player-birthdays": `export const PlayerBirthdays=()=>null;`,
    "./square-card": `export const SquareCard=()=>null;`,
    "@/components/household-access": `export const HouseholdAccess=()=>null;`,
    "./operations": `export const Participants=()=>null;`,
    "./booking-changes": `export const ClubCancellationChoices=()=>null;export const RescheduleBooking=()=>null;`,
    "./credit-booking": `export const CreditBooking=()=>null;`,
    "@/lib/training-events-api": `export const getTrainingEvents=async()=>globalThis.__eventsFixture.events;export const getEventFamily=async()=>globalThis.__eventsFixture.familyPromise ?? globalThis.__eventsFixture.family;export const startEventCheckout=async({data})=>{globalThis.__eventsFixture.calls.push(data);return {orderId:'order',totalCents:4567,holdUntil:'2030-06-01',square:{}}};export const getEventOffice=async()=>({events:globalThis.__eventsFixture.events,registrations:[],coaches:[{id:'coach',name:'Assigned Coach'}]});export const saveEvent=async({data})=>{globalThis.__eventsFixture.saved.push(data);return {...data,revision:data.revision+1};};`,
  };
  const out = resolve("artifacts/events-render.mjs");
  await mkdir("artifacts", { recursive: true });
  const result = await build({
    stdin: {
      contents: `export {EventsPage} from './src/routes/events';export {EventOffice} from './src/components/event-office';export {FamilyBilling} from './src/components/commerce/family-billing';`,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    bundle: true,
    platform: "node",
    format: "esm",
    write: false,
    external: ["react", "react/*", "react-dom", "react-dom/*"],
    plugins: [
      {
        name: "event-fixture",
        setup(b) {
          b.onResolve({ filter: /.*/ }, (a) =>
            mocks[a.path] ? { path: a.path, namespace: "fixture" } : null,
          );
          b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({
            contents: mocks[a.path],
            loader: "js",
          }));
        },
      },
    ],
  });
  await writeFile(out, result.outputFiles[0].text);
  const { EventsPage, EventOffice, FamilyBilling } = await import(pathToFileURL(out).href);
  let root = createRoot(document.getElementById("root"));
  const host = document.getElementById("root");
  const button = (text) => [...host.querySelectorAll("button")].find((b) => b.textContent === text);
  try {
    await act(async () => root.render(createElement(EventsPage)));
    const trainingNav = host.querySelector('nav[aria-label="Training"]');
    assert.ok(trainingNav);
    assert.equal(trainingNav.querySelector('a[href="/events"]')?.getAttribute("aria-current"), "page");
    assert.match(host.textContent, /Summer Skills Clinic/);
    assert.match(host.textContent, /Current facility/);
    assert.match(host.textContent, /Office enrolled camp/);
    assert.match(host.textContent, /Online registration is not available/);
    assert.match(host.textContent, /\$45.67/);
    await act(async () => button("Calendar").click());
    assert.ok(host.querySelector('[aria-label="Upcoming events calendar"]'));
    await act(async () => button("Upcoming events").click());
    await act(async () => button("Register for This Camp").click());
    assert.equal(host.querySelector("form"), null);
    assert.equal(fixture.created, undefined);
    assert.match(host.textContent, /Existing athlete missing from this list/);
    const choose = host.querySelector("select");
    await act(async () => {
      choose.value = "player";
      choose.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
    assert.equal(button("Continue to secure payment").disabled, true);
    await act(async () => host.querySelector("input[type=checkbox]").click());
    await act(async () => button("Continue to secure payment").click());
    assert.equal(fixture.calls.length, 1);
    assert.equal(fixture.calls[0].athleteId, "player");
    assert.equal(fixture.created, undefined, "linked athlete is reused without creating another record");
    assert.equal(fixture.calls[0].revision, 1);
    assert.match(host.textContent, /Secure payment 4567/);
    await act(async () => root.unmount());
    root = createRoot(host);
    await act(async () => root.render(createElement(EventOffice)));
    await act(async () => button("Edit event").click());
    assert.equal(
      [...host.querySelectorAll("label")]
        .find((l) => l.textContent.includes("Full-camp price"))
        .querySelector("input").value,
      "45.67",
    );
    assert.match(host.textContent, /Assigned Coach/);
    await act(async () =>
      host
        .querySelector("form")
        .dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true })),
    );
    assert.equal(fixture.saved.length, 1);
    assert.equal(fixture.saved[0].priceCents, 4567);

    const camp = {
      ...event,
      pricingMode: "both",
      minAge: 8,
      maxAge: 12,
      type: "skills-class",
      priceCents: 12500,
      dayPriceCents: 5000,
      sessions: [
        { date: "2030-06-03", start: "13:00", end: "15:00" },
        { date: "2030-06-05", start: "13:00", end: "15:00" },
        { date: "2030-06-07", start: "14:00", end: "16:00" },
      ],
    };
    fixture.events = [camp];
    await act(async () => root.unmount());
    root = createRoot(host);
    await act(async () => root.render(createElement(EventOffice)));
    await act(async () => button("Edit event").click());
    assert.match(host.textContent, /Full camp or individual days/);
    assert.deepEqual(
      [...host.querySelectorAll("input[type=time]")].map((x) => x.value),
      ["13:00", "15:00", "13:00", "15:00", "14:00", "16:00"],
    );
    await act(async () => button("Copy first day’s times to all days").click());
    assert.deepEqual(
      [...host.querySelectorAll("input[type=time]")].map((x) => x.value),
      ["13:00", "15:00", "13:00", "15:00", "13:00", "15:00"],
    );
    await act(async () => button("Add another camp day").click());
    assert.equal(host.querySelectorAll("input[type=date]").length, 4);
    assert.deepEqual(
      [...host.querySelectorAll("input[type=time]")].slice(-2).map((x) => x.value),
      ["13:00", "15:00"],
    );
    await act(async () =>
      [...host.querySelectorAll("button")]
        .filter((b) => b.textContent === "Remove day")
        .at(-1)
        .click(),
    );
    await act(async () =>
      host
        .querySelector("form")
        .dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true })),
    );
    assert.equal(fixture.saved.at(-1).pricingMode, "both");
    assert.equal(fixture.saved.at(-1).minAge, 8);
    assert.equal(fixture.saved.at(-1).maxAge, 12);
    assert.equal(fixture.saved.at(-1).type, "skills-class");
    assert.equal(fixture.saved.at(-1).dayPriceCents, 5000);
    assert.equal(fixture.saved.at(-1).sessions.length, 3);
    await act(async () => root.unmount());
    root = createRoot(host);
    await act(async () => root.render(createElement(EventsPage)));
    await act(async () => button("Register for This Camp").click());
    assert.match(host.textContent, /\$125.00 total per player/);
    assert.match(host.textContent, /Ages 8–12/);
    await act(async () => host.querySelectorAll("input[type=radio]")[1].click());
    assert.match(host.textContent, /Select camp days to see your total/);
    await act(async () => host.querySelectorAll("input[type=checkbox]")[0].click());
    await act(async () => host.querySelectorAll("input[type=checkbox]")[2].click());
    assert.match(host.textContent, /\$100.00 total per player/);
    await act(async () => {
      const player = host.querySelector("select");
      player.value = "player";
      player.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
    await act(async () => [...host.querySelectorAll("input[type=checkbox]")].at(-1).click());
    await act(async () => button("Continue to secure payment").click());
    assert.equal(fixture.calls.at(-1).option, "days");
    assert.deepEqual(fixture.calls.at(-1).dates, ["2030-06-03", "2030-06-07"]);

    await act(async () => root.unmount());
    root = createRoot(host);
    fixture.events = [event];
    fixture.family = { players: [], registrations: [], operationalEnrollments: [] };
    let finishOperational;
    fixture.operationalPromise = new Promise((resolve) => (finishOperational = resolve));
    await act(async () => root.render(createElement(EventsPage)));
    assert.match(host.textContent, /Summer Skills Clinic/);
    assert.doesNotMatch(host.textContent, /Loading events/);
    await act(async () => button("Register for This Camp").click());
    assert.match(host.textContent, /No athletes linked to this account yet/);
    assert.match(host.textContent, /Do not add your athlete again/);
    assert.ok(host.querySelector('a[href="tel:+19189228114"]'));
    assert.equal(host.querySelector("form"), null, "existing unlinked families are offered help before adding");
    assert.equal(fixture.created, undefined);
    assert.equal(button("Continue to secure payment"), undefined);
    await act(async () => button("Add an athlete").click());
    const form = host.querySelector("form");
    form.elements.name.value = "New Athlete";
    form.elements.birthDate.value = "2018-06-03";
    form.elements.sport.value = "baseball";
    form.elements.throws.value = "R";
    form.elements.bats.value = "L";
    let finishFamily;
    fixture.familyPromise = new Promise((resolve) => (finishFamily = resolve));
    await act(async () =>
      form.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true })),
    );
    assert.equal(fixture.created.name, "New Athlete");
    assert.match(host.textContent, /Athlete saved successfully/);
    assert.doesNotMatch(host.textContent, /Saving…/);
    await act(async () =>
      finishFamily({
        players: [{ id: "new-athlete", name: "New Athlete", birthDate: "2018-06-03" }],
        registrations: [],
        operationalEnrollments: [],
      }),
    );
    assert.match(host.textContent, /Athlete saved. You can continue registration/);
    assert.equal(host.querySelector("select").value, "new-athlete");
    assert.equal(button("Continue to secure payment").disabled, true);
    await act(async () => host.querySelector("input[type=checkbox]").click());
    await act(async () => button("Continue to secure payment").click());
    assert.equal(fixture.calls.at(-1).athleteId, "new-athlete");
    await act(async () => finishOperational([]));

    await act(async () => root.unmount());
    root = createRoot(host);
    fixture.billing = {
      athletes: [], bookings: [], subscriptions: [], credits: [], orders: [], payments: [],
      invoices: [], historyHasMore: false,
    };
    fixture.squareReads = 0;
    await act(async () => root.render(createElement(FamilyBilling)));
    await act(async () => button("Add an athlete").click());
    const familyForm = host.querySelector("form");
    familyForm.elements.name.value = "Family Athlete";
    familyForm.elements.birthDate.value = "2018-06-03";
    familyForm.elements.sport.value = "baseball";
    familyForm.elements.throws.value = "R";
    familyForm.elements.bats.value = "R";
    let finishBilling;
    fixture.billingPromise = new Promise((resolve) => (finishBilling = resolve));
    await act(async () =>
      familyForm.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true })),
    );
    assert.match(host.textContent, /Athlete saved successfully/);
    assert.doesNotMatch(host.textContent, /Saving…/);
    await act(async () =>
      finishBilling({
        ...fixture.billing,
        athletes: [{ id: "new-athlete", name: "Family Athlete" }],
      }),
    );
    assert.match(host.textContent, /Family Athlete/);
    assert.match(host.textContent, /Athlete saved successfully/);
    assert.equal(fixture.squareReads, 1);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    globalThis.FormData = previousFormData;
    delete globalThis.__eventsFixture;
    await rm(out, { force: true });
  }
});
