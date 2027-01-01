import { catalogFixture } from "../src/lib/testing/catalog-fixture.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { buildPublicCatalog } from "../src/lib/ops.ts";
import { approvedProducts } from "../src/lib/commerce/catalog.ts";

// Real components and catalog. Only router/auth/network boundaries are isolated.
// This verifies markup and interactions, not browser CSS geometry.
test("public navigation, sport links and purchase availability agree with the live launch scope", async () => {
  const temp = await mkdtemp("scripts/.audit-ui-"),
    outfile = temp + "/navigation.mjs";
  const dom = new JSDOM('<div id="root"></div>', { url: "https://audit.example.invalid/training" });
  dom.window.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  dom.window.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  const old = {
    window: globalThis.window,
    document: globalThis.document,
    act: globalThis.IS_REACT_ACT_ENVIRONMENT,
    fetch: globalThis.fetch,
  };
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  // jsdom 27's selector engine can miss quoted hrefs containing query separators.
  // Compare the exact DOM attribute instead, keeping the original URL and scope assertions.
  const linkByHref = (container, href) =>
    (container && [...container.querySelectorAll("a[href]")].find((a) => a.getAttribute("href") === href)) ?? null;
  const state = {
    catalog: { ...(await catalogFixture()), purchaseAvailability: { ready: true, scope: "cages" } },
    path: "/training",
    navigate: null,
    events: [],
    gameRows: [],
    user: null,
    checkoutAthletes: [],
  };
  globalThis.__auditNav = state;
  let root;
  globalThis.fetch = async (url) => {
    assert.ok(String(url).startsWith("/api/fundraising/teams"));
    return Response.json({ teams: [] });
  };
  try {
    await build({
      stdin: {
        contents: `export {AppShell} from './src/components/app-shell';export {Route as Training} from './src/routes/training';export {Route as Teams} from './src/routes/teams';export {Route as Home} from './src/routes/index';export {Route as Games} from './src/routes/games';`,
        resolveDir: process.cwd(),
        loader: "tsx",
      },
      outfile,
      bundle: true,
      platform: "node",
      format: "esm",
      packages: "external",
      plugins: [
        {
          name: "ui-boundaries",
          setup(b) {
            b.onResolve({ filter: /^@tanstack\/react-router$/ }, () => ({
              path: "router",
              namespace: "audit-nav",
            }));
            b.onResolve({ filter: /use-current-user$/ }, () => ({
              path: "user",
              namespace: "audit-nav",
            }));
            b.onResolve({ filter: /auth\/gates$/ }, () => ({
              path: "gates",
              namespace: "audit-nav",
            }));
            b.onResolve({ filter: /use-catalog$/ }, () => ({
              path: "catalog",
              namespace: "audit-nav",
            }));
            b.onResolve({ filter: /person-api$/ }, () => ({
              path: "people",
              namespace: "audit-nav",
            }));
            b.onResolve({ filter: /commerce\/api$/ }, () => ({
              path: "checkout",
              namespace: "audit-nav",
            }));
            b.onResolve({ filter: /games-api$/ }, () => ({
              path: "games-api",
              namespace: "audit-nav",
            }));
            b.onLoad({ filter: /.*/, namespace: "audit-nav" }, (a) => ({
              loader: "js",
              resolveDir: process.cwd(),
              contents: {
                router: `import {createElement} from 'react';export const Link=({to,search,hash,children,...props})=>createElement('a',{...props,href:to+(search?'?'+new URLSearchParams(Object.entries(search).filter(([,v])=>v!==undefined&&v!==null)):'')+(hash?'#'+hash:'')},children);export const Outlet=()=>null;export const createFileRoute=()=>options=>({...options,useSearch:()=>({view:'watch',game:undefined}),useLoaderData:()=>globalThis.__auditNav.path==='/games'?{games:globalThis.__auditNav.gameRows,loaded:true}:globalThis.__auditNav.path==='/'?{catalog:{catalog:globalThis.__auditNav.catalog,failed:false},homepage:{content:{coaches:[],testimonials:[]},failed:false},journal:{feed:null,failed:false}}:globalThis.__auditNav.path==='/training'?{catalog:{catalog:globalThis.__auditNav.catalog,failed:false},people:[]}:globalThis.__auditNav.path==='/teams'?{events:globalThis.__auditNav.events,teams:[]}:globalThis.__auditNav.events});export const useNavigate=()=>value=>{globalThis.__auditNav.navigate=value;return Promise.resolve();};export const useRouterState=({select})=>select({location:{pathname:globalThis.__auditNav.path}});`,
                user: "export const useCurrentUser=()=>globalThis.__auditNav.user;export const useCurrentUserState=()=>({user:globalThis.__auditNav.user,isPending:false});",
                gates:
                  "export const SignedIn=({children})=>globalThis.__auditNav.user?children:null;export const SignedOut=({children})=>globalThis.__auditNav.user?null:children;",
                people: "export const getPublicPeople=async()=>[];",
                checkout:
                  "export const getCheckoutContext=async()=>({athletes:globalThis.__auditNav.checkoutAthletes});",
                catalog:
                  "export const useLiveCatalog=()=>globalThis.__auditNav.catalog;export const CatalogProvider=({children})=>children;",
                "games-api":
                  'export const getPublicGames=async()=>[];export const getAdminGames=async()=>[];export const saveGame=async()=>{throw new Error("Owner only")};',
              }[a.path],
            }));
          },
        },
      ],
    });
    const ui = await import(pathToFileURL(process.cwd() + "/" + outfile));
    root = createRoot(document.getElementById("root"));
    await act(async () =>
      root.render(createElement(ui.AppShell, null, createElement(ui.Training.component))),
    );
    const primary = [
      ...document.querySelectorAll(
        'nav[aria-label="Primary"] ul > li > a, nav[aria-label="Primary"] ul > li > button',
      ),
    ];
    assert.deepEqual(
      primary.map((a) => a.textContent?.trim()),
      ["Home", "Teams", "Training", "Plans & Passes", "Facility", "Articles & News"],
    );
    assert.equal(primary.length, 6);
    assert.equal(
      document.querySelector('nav[aria-label="Primary"] ul')?.className.includes("grid-cols-6"),
      true,
    );
    assert.equal(primary[2].getAttribute("aria-current"), "page");
    assert.equal(primary[1].getAttribute("aria-expanded"), "false");
    assert.equal(primary[4].getAttribute("href"), "/facility");
    assert.equal(primary[5].getAttribute("href"), "/articles");
    assert.equal(primary[3].getAttribute("aria-expanded"), "false");
    assert.equal(document.querySelector('footer a[href^="/games"]')?.textContent, "Games");
    assert.equal(document.querySelector('footer a[href*="prospects-live"]'), null);
    assert.equal(document.querySelector('a[href*="chatgpt.site"]'), null);
    assert.match(document.querySelector("header")?.textContent ?? "", /Prospects Sports Academy/);
    assert.doesNotMatch(
      document.querySelector("header")?.textContent ?? "",
      /Oklahoma Prospects Academy/,
    );
    const wordmark = document.querySelector("[data-club-wordmark]");
    assert.equal(wordmark?.textContent?.replace(/\s+/g, " ").trim(), "Prospects Sports Academy");
    assert.equal(
      document.querySelector(".club-wordmark-gap")?.hasAttribute("aria-hidden"),
      false,
      "wordmark space is part of the accessible name",
    );
    function accessibleName(node) {
      if (!node || (node.getAttribute && node.getAttribute("aria-hidden") === "true")) return "";
      if (node.nodeType === 3) return node.textContent || "";
      if (node.tagName === "IMG") return node.getAttribute("alt") || "";
      const labelled = node.getAttribute?.("aria-label");
      if (labelled) return labelled;
      return [...node.childNodes].map(accessibleName).join("");
    }
    const home = document.querySelector('header a[href="/"]');
    assert.equal(
      accessibleName(home).replace(/\s+/g, " ").trim(),
      "Prospects Sports Academy",
    );
    assert.deepEqual(
      [...wordmark.querySelectorAll(".club-wordmark-line")].map((node) =>
        node.textContent.replace(/\s+/g, " ").trim(),
      ),
      ["Prospects Sports", "Academy"],
    );
    assert.doesNotMatch(
      document.querySelector("header")?.innerHTML ?? "",
      /truncate|text-ellipsis|ellipsis/,
    );
    const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
    assert.match(css, /\.club-wordmark\s*\{[^}]*overflow:\s*visible;[^}]*text-overflow:\s*clip;/);
    const narrow = css.slice(css.indexOf("@media (max-width: 360px)")); // Later booking-specific media rules do not replace the wordmark rules.
    assert.match(narrow, /font-size:\s*0\.94rem/);
    assert.match(narrow, /white-space:\s*normal/);
    assert.match(narrow, /\.club-wordmark-line \{ display: block; white-space: normal; \}/);
    assert.match(narrow, /\.club-wordmark-gap \{ display: none; \}/);
    assert.match(wordmark.className, /max-\[360px\]:text-\[0\.94rem\]/);
    assert.doesNotMatch(wordmark.className, /whitespace-nowrap/);
    const auth = document.querySelector('header a[href^="/login"]');
    assert.match(auth?.className ?? "", /min-w-24/);
    assert.match(auth?.className ?? "", /whitespace-nowrap/);
    assert.match(document.querySelector("header")?.innerHTML ?? "", /whitespace-nowrap">Est\./);
    for (const link of primary)
      assert.match(link.className, /focus-visible:outline-offset-\[-3px\]/);
    assert.ok(document.querySelector('footer a[href="/contact"]'));
    const guestPayLinks = [...document.querySelectorAll('a[href^="/pay"]')];
    assert.ok(guestPayLinks.length > 0, "Guests can browse lesson times while payment is unavailable");
    for (const link of guestPayLinks) {
      const { pathname, searchParams } = new URL(link.href);
      assert.equal(pathname, "/pay");
      assert.equal(searchParams.get("kind"), "lesson");
      assert.ok(searchParams.get("id"));
      assert.match(link.getAttribute("aria-label") || link.textContent, /^View (available )?times/i);
    }
    assert.match(document.body.textContent, /Online lesson checkout temporarily unavailable/);
    // Owner decision 2026-12-10: no assessment gate; first lesson doubles as the assessment.
    assert.match(document.body.textContent, /first lesson doubles as your assessment, at the normal lesson price/i);
    assert.doesNotMatch(document.body.textContent, /require[sd]? a completed assessment|Assessment required before/i);
    assert.doesNotMatch(document.querySelector("#main").textContent, /Ask about|OP-[1-7]/i);
    assert.ok(document.querySelectorAll("#memberships article").length > 0);
    assert.match(document.querySelector("#youth-lessons").textContent, /11U and under/);
    assert.equal(document.querySelector('#assessments a[href^="/pay"]'), null, "No assessment-first CTA");
    assert.equal(document.querySelector('#memberships a[href^="/pay"]'), null);
    const remote = [...document.querySelectorAll("article")].find((a) =>
      a.textContent.includes("Remote HS Pitching"),
    );
    assert.ok(remote, "Development plans remain visible while remote checkout is gated");
    assert.doesNotMatch(
      document.querySelector("#memberships").textContent,
      /one-time \$\d+(?:\.00)? (?:assessment |first-month )?fee|First month/i,
    );
    const menuTrigger = [...document.querySelectorAll("header button")].find(
      (b) => b.textContent.trim() === "Menu",
    );
    await act(async () => menuTrigger.click());
    const menu = document.querySelector('[aria-label="Menu destinations"]');
    assert.equal(menu.children.length, 9, "Mobile menu has nine primary rows");
    assert.ok(menu.querySelector('a[href="/facility"]'));
    assert.equal(menu.querySelector('a[href="/merchandise"]'), null);
    assert.equal(menu.querySelector('a[href="/games"], a[href^="/games"]'), null);
    const groupButton = (name) =>
      [...menu.querySelectorAll("button")].find((b) => b.textContent.trim() === name);
    for (const name of ["Training", "Teams", "Plans & Passes"])
      assert.equal(groupButton(name).getAttribute("aria-expanded"), "false");
    await act(async () => groupButton("Training").click());
    assert.equal(document.getElementById("site-menu-Training").hidden, false);
    assert.equal(document.getElementById("site-menu-Training").querySelectorAll("a").length, 4);
    assert.equal(
      document.getElementById("site-menu-Training").querySelector('a[href="/facility"]'),
      null,
      "Facility is only a top-level mobile item",
    );
    assert.equal(
      document.getElementById("site-menu-Training").querySelector('a[href="/memberships"]'),
      null,
      "Cage Passes is not repeated under Training",
    );
    await act(async () => groupButton("Plans & Passes").click());
    assert.equal(document.getElementById("site-menu-Training").hidden, true);
    const memberships = document.getElementById("site-menu-Memberships");
    assert.equal(memberships.hidden, false);
    assert.equal(
      memberships.querySelector('a[href="/training?view=plans"]').textContent,
      "Coaching Plans",
    );
    assert.equal(memberships.querySelector('a[href="/memberships"]')?.textContent, "Cage Passes");
    assert.equal(
      menu.querySelectorAll('a[href="/facility"]').length,
      1,
      "Facility appears once in the mobile menu",
    );
    assert.equal(
      menu.querySelectorAll('a[href="/memberships"]').length,
      1,
      "Cage Memberships appears once in the mobile menu",
    );
    assert.equal(menu.querySelector('a[href="/login?next=%2Faccount"]').textContent, "Sign In");
    assert.equal(menu.querySelector('a[href="/about"]').textContent, "About");
    await act(async () => memberships.querySelector('a[href="/training?view=plans"]').click());
    assert.equal(
      document.querySelector("dialog").open,
      false,
      "Selecting a same-route view closes the menu",
    );
    state.path = "/teams";
    await act(async () =>
      root.render(createElement(ui.AppShell, null, createElement(ui.Teams.component))),
    );
    assert.equal(
      document.querySelector('nav[aria-label="Team sports"]'),
      null,
      "No duplicate sports navbar above Teams",
    );
    await act(async () => primary[1].click());
    assert.equal(primary[1].getAttribute("aria-expanded"), "true");
    assert.deepEqual(
      [...document.querySelectorAll('[aria-label="Teams destinations"] a')].map(
        (a) => a.textContent,
      ),
      [
        "Baseball",
        "Softball",
        "Coaches",
        "Tryouts",
        "Players",
        "Parent & Player Handbook",
        "Explore all teams",
      ],
    );
    const choices = [...document.querySelectorAll('[aria-label="Teams destinations"] a')];
    assert.deepEqual(
      choices.map((a) => a.getAttribute("href")),
      ["/baseball", "/softball", "/coaches", "/tryouts", "/players", "/handbook", "/teams"],
    );
    await act(async () => choices[1].click());
    assert.equal(primary[1].getAttribute("aria-expanded"), "false");
    assert.equal(document.querySelector('a[href*="sport=Softball"][href*="age="]'), null);
    assert.equal(
      document.querySelector('#softball a[href="/tryouts?sport=Softball#register"]')?.textContent,
      "Tryouts",
    );
    assert.doesNotMatch(
      document.querySelector("#softball").textContent,
      /Rusty|14U B|Teams forming|Sarah Blankenship/,
    );
    assert.match(
      document.querySelector("#baseball").textContent,
      /No group tryouts are currently scheduled/,
    );
    assert.match(
      document.querySelector("#softball").textContent,
      /No group tryouts are currently scheduled/,
    );
    state.events = [
      {
        id: "test-baseball",
        sport: "Baseball",
        season: "Spring 2027",
        ageGroups: ["15U"],
        date: "2026-12-12",
        startTime: "10:00",
        endTime: "12:00",
        location: "Prospects field",
        capacity: 24,
        status: "published",
        revision: 0,
      },
      {
        id: "test-softball",
        sport: "Softball",
        season: "Spring 2027",
        ageGroups: ["12U"],
        date: "2026-12-13",
        startTime: "13:00",
        endTime: "15:00",
        location: "Prospects cages",
        capacity: 18,
        status: "published",
        revision: 0,
      },
    ];
    await act(async () =>
      root.render(createElement(ui.AppShell, null, createElement(ui.Teams.component))),
    );
    assert.match(document.querySelector("#baseball").textContent, /December 12, 2026/);
    assert.match(document.querySelector("#softball").textContent, /December 13, 2026/);
    assert.doesNotMatch(
      document.querySelector("#baseball").textContent,
      /No group tryouts are currently scheduled/,
    );
    assert.doesNotMatch(
      document.querySelector("#softball").textContent,
      /No group tryouts are currently scheduled/,
    );
    const stored = {
      id: "s1",
      kind: "lesson",
      name: "Assessment",
      discipline: "Pitching",
      price: 155,
      minutes: 75,
      active: true,
      includes: [],
      perks: [],
    };
    assert.equal(
      buildPublicCatalog([stored]).lessons[0].price,
      approvedProducts([stored])[0].price,
    );
    state.path = "/";
    await act(async () =>
      root.render(createElement(ui.AppShell, null, createElement(ui.Home.component))),
    );
    const tryoutLabels = [...document.querySelectorAll("a")].filter(
      (a) => a.textContent.trim() === "Tryouts" && a.getAttribute("href") === "/tryouts",
    );
    assert.equal(tryoutLabels.length, 2);
    assert.equal(
      [...document.querySelectorAll("a")].some((a) =>
        /Softball teams & tryouts|Free Spring tryout|Prospects Live/.test(a.textContent),
      ),
      false,
    );
    assert.equal(
      document.querySelector('a[href*="chatgpt.site"], a[aria-label*="Prospects Live"]'),
      null,
    );
    assert.doesNotMatch(document.body.textContent, /Tryouts is for baseball and softball/);
    assert.doesNotMatch(document.body.textContent, /Free · request a tryout|Earn a roster spot/);
    assert.equal([...document.querySelectorAll('a[href="/tryouts"]')].length, 3);
    const listing = document.querySelector('a[href^="https://search.google.com/local/writereview?placeid=ChIJ"]');
    assert.match(listing?.textContent ?? "", /Write a Google review/);
    assert.match(document.body.textContent, /Leave a Google review/);
    assert.match(document.body.textContent, /Prospects Sports Facility/);
    state.path = "/training";
    state.catalog.purchaseAvailability = { ready: true, scope: "all" };
    await act(async () =>
      root.render(createElement(ui.AppShell, null, createElement(ui.Training.component))),
    );
    assert.ok(
      linkByHref(document, "/pay?kind=membership&id=m1"),
      "Signed-out families have a real enrollment link",
    );
    assert.ok(
      linkByHref(document.querySelector("#lesson-pitching"), "/pay?kind=lesson&id=s3"),
      "Signed-out families can start ordinary lesson checkout without an assessment",
    );
    assert.doesNotMatch(
      document.querySelector("#main").textContent,
      /Enrollment temporarily unavailable/,
    );
    const tabs = [...document.querySelectorAll('[role="tab"]')];
    assert.deepEqual(
      tabs.map((t) => t.textContent),
      ["Pitching", "Hitting", "Catching", "Fielding"],
    );
    assert.equal(document.querySelectorAll('[role="tabpanel"]:not([hidden])').length, 1);
    await act(async () => tabs[1].click());
    assert.equal(tabs[1].getAttribute("aria-selected"), "true");
    assert.equal(document.querySelector("#lesson-pitching").hidden, true);
    assert.equal(document.querySelector("#lesson-hitting").hidden, false);
    await act(async () =>
      tabs[1].dispatchEvent(
        new dom.window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
      ),
    );
    assert.equal(document.querySelector("#tab-catching").getAttribute("aria-selected"), "true");
    assert.equal(document.activeElement.id, "tab-catching");
    const guestCatching = linkByHref(document.querySelector("#lesson-catching"), "/pay?kind=lesson&id=s10");
    assert.ok(guestCatching, "Guests can browse private lesson times before assessment");
    assert.match(guestCatching.getAttribute("aria-label") || guestCatching.textContent, /^View (available )?times/i);
    assert.doesNotMatch(document.querySelector("#lesson-catching").textContent, /Assessment required before/i);
    assert.equal(
      document.querySelectorAll('#memberships > section[aria-label="In-Person Training"] article')
        .length,
      3,
    );
    assert.equal(
      document.querySelectorAll('#memberships > section[aria-label="Small-Group Training"] article')
        .length,
      1,
    );
    assert.equal(
      document.querySelectorAll('#memberships > section[aria-label="Remote Coaching"] article')
        .length,
      1,
    );
    assert.ok(
      [...document.querySelectorAll("#memberships summary")].some(
        (n) => n.textContent === "Plan Details",
      ),
    );
    state.user = { id: "audit-parent" };
    state.checkoutAthletes = [
      { id: "assessed", name: "Assessed athlete", assessmentComplete: true },
      { id: "sibling", name: "Sibling", assessmentComplete: false },
    ];
    await act(async () =>
      root.render(createElement(ui.AppShell, null, createElement(ui.Training.component))),
    );
    const athlete = document.querySelector("#lesson-booking select");
    assert.ok(athlete);
    await act(async () => {
      athlete.value = "assessed";
      athlete.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
    assert.ok(
      linkByHref(document.querySelector("#lesson-catching"), "/pay?kind=lesson&id=s10"),
      "Assessed athlete can view lesson times",
    );
    assert.equal(document.querySelector('[data-first-month-assessment="m1"]'), null);
    assert.ok(
      linkByHref(document, "/pay?kind=membership&id=m5"),
      "Assessed athlete can enroll in remote coaching",
    );
    await act(async () => {
      athlete.value = "sibling";
      athlete.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
    assert.doesNotMatch(
      document.querySelector("#lesson-catching").textContent,
      /Assessment required before/i,
      "An unassessed athlete is not locked out",
    );
    assert.equal(document.querySelector('[data-first-month-assessment="m1"]'), null);
    assert.ok(
      linkByHref(document, "/pay?kind=membership&id=m5"),
      "Unassessed athlete can enroll in remote coaching",
    );
    assert.equal(
      linkByHref(document, "/pay?kind=membership&id=m4"),
      null,
      "Unpublished group enrollment stays closed",
    );
    state.user = null;
    state.path = "/games";
    await act(async () =>
      root.render(createElement(ui.AppShell, null, createElement(ui.Games.component))),
    );
    assert.equal(document.querySelector('nav[aria-label="Primary"] a[href="/games"]'), null);
    assert.ok(document.querySelector('footer a[href^="/games"]'));
    const games = document.querySelector("#main");
    assert.match(games?.querySelector("h1")?.textContent ?? "", /^Games/);
    assert.match(games?.textContent ?? "", /Watch.*Schedule.*Scores.*Replays.*Teams/);
    assert.match(games?.textContent ?? "", /Nothing published here yet/);
    assert.match(games?.textContent ?? "", /Coach Steve's Prospects Live concept/);
    assert.equal(games?.querySelector("iframe"), null);
    assert.equal(games?.querySelector('a[href*="chatgpt.site"]'), null);
    assert.equal(
      [...games.querySelectorAll("a")].every(
        (a) => !String(a.getAttribute("href")).startsWith("http"),
      ),
      true,
    );
    state.path = "/office/journal";
    await act(async () => root.render(createElement(ui.AppShell)));
    assert.deepEqual(
      [
        ...document.querySelectorAll(
          'nav[aria-label="Primary"] ul > li > a, nav[aria-label="Primary"] ul > li > button',
        ),
      ].map((node) => node.textContent.trim()),
      ["Home", "Train", "Teams", "Book", "Games", "Shop"],
      "Private workspaces preserve the existing staff navigation",
    );
    assert.ok(
      document.querySelector('nav[aria-label="Primary"] ul')?.className.includes("grid-cols-6"),
    );
  } finally {
    if (root) await act(async () => root.unmount());
    dom.window.close();
    globalThis.window = old.window;
    globalThis.document = old.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = old.act;
    globalThis.fetch = old.fetch;
    delete globalThis.__auditNav;
    await rm(temp, { recursive: true, force: true });
  }
});
