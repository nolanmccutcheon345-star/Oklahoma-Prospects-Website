import { CatalogStatus } from "@/components/catalog-status";
import { AthleteSelector, athleteScope } from "@/components/pd/athlete-selector";
import { getPublicPeople } from "@/lib/person-api";
import type { PublicPerson } from "@/lib/person-contracts";
import { membershipFeatureAppearance } from "@/lib/membership-display";
import { canPurchase } from "@/lib/purchase-availability";
import { YOUTH_PRODUCTS, formatDollars } from "@/lib/pricing";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { type LessonService } from "@/lib/catalog";
import { getCheckoutContext } from "@/lib/commerce/api";
import { MEMBERSHIP_RULES } from "@/lib/pd";
import { perSessionPrice, plansCostLessPerSession } from "@/lib/session-value";
import { useLiveCatalog } from "@/lib/use-catalog";
import { useCurrentUser } from "@/lib/auth/use-current-user";

import { publicRequest } from "@/lib/public-request";
import { FrontDeskHelp } from "./front-desk-help";

export function CatalogAndBook({
  view,
  instructor,
  initialPeople,
}: {
  view: "lessons" | "plans";
  instructor?: string;
  initialPeople?: PublicPerson[] | null;
}) {
  const [peopleAttempt, setPeopleAttempt] = useState(0);
  const [people, setPeople] = useState<PublicPerson[]>(initialPeople ?? []);
  const [peopleStatus, setPeopleStatus] = useState<"loading" | "ready" | "error">(
    initialPeople ? "ready" : "loading",
  );
  useEffect(() => {
    if (initialPeople && peopleAttempt === 0) {
      setPeople(initialPeople);
      setPeopleStatus("ready");
      return;
    }
    let active = true;
    setPeopleStatus("loading");
    publicRequest(getPublicPeople())
      .then((p) => {
        if (active) {
          setPeople(p);
          setPeopleStatus("ready");
        }
      })
      .catch(() => {
        if (active) {
          setPeople([]);
          setPeopleStatus("error");
        }
      });
    return () => {
      active = false;
    };
  }, [initialPeople, peopleAttempt]);
  const instructorsLoaded = peopleStatus === "ready";
  const selectedInstructor = people.find((p) => p.coachId === instructor && p.instructor);
  const user = useCurrentUser();
  const userId = user?.id;
  const catalog = useLiveCatalog();
  const [sport, setSport] = useState("all");
  const [agePath, setAgePath] = useState("all");
  const [discipline, setDiscipline] = useState("Pitching");
  const [athletes, setAthletes] = useState<
    { id: string; name: string; assessmentComplete: boolean }[]
  >([]);
  const [athleteId, setAthleteId] = useState("");
  const [scopeRole, setScopeRole] = useState("parent");
  const [loadingAthletes, setLoadingAthletes] = useState(false);
  const [athleteError, setAthleteError] = useState("");
  const instructorLessons = instructor
    ? selectedInstructor
      ? catalog.lessons.filter((s) => selectedInstructor.serviceIds.includes(s.id))
      : []
    : catalog.lessons;
  const lessons = instructorLessons.filter(
    (item) =>
      (sport === "all" ||
        people.some(
          (p) =>
            p.bookable &&
            p.sports.includes(sport as "baseball" | "softball") &&
            p.serviceIds.includes(item.id),
        )) &&
      (agePath === "all" ||
        (agePath === "youth" ? YOUTH_PRODUCTS.has(item.id) : !YOUTH_PRODUCTS.has(item.id))),
  );
  const selectedAthlete = athletes.find((a) => a.id === athleteId);

  useEffect(() => {
    let active = true;
    if (!userId) {
      setAthletes([]);
      setAthleteId("");
      setLoadingAthletes(false);
      setAthleteError("");
      return;
    }
    setLoadingAthletes(true);
    setAthleteError("");
    publicRequest(getCheckoutContext())
      .then((value) => {
        if (!active) return;
        setAthletes(value.athletes);
        setScopeRole(value.athleteScopeRole);
        setAthleteId((current) =>
          value.athletes.some((a) => a.id === current)
            ? current
            : value.athletes.length === 1
              ? value.athletes[0].id
              : "",
        );
      })
      .catch(() => {
        if (!active) return;
        setAthletes([]);
        setAthleteId("");
        setAthleteError(
          "We could not load your athletes. Reload before booking.",
        );
      })
      .finally(() => {
        if (active) setLoadingAthletes(false);
      });
    return () => {
      active = false;
    };
  }, [userId]);

  if (catalog.status === "loading" || catalog.status === "error")
    return (
      <div className="mx-auto max-w-6xl px-5 py-8">
        <CatalogStatus
          label="available lessons and training plans"
          error={catalog.status === "error"}
          retry={() => {
            catalog.retry();
            setPeopleAttempt((n) => n + 1);
          }}
        />
      </div>
    );
  const groups = ["Pitching", "Hitting", "Catching", "Fielding"] as const;
  const availableGroups = groups.filter((group) =>
    lessons.some((item) => item.discipline === group && !item.group),
  );
  const activeGroup = availableGroups.find((group) => group === discipline) ?? availableGroups[0];
  return (
    <div className="mx-auto max-w-6xl px-5 py-8">
      {peopleStatus === "error" && (
        <CatalogStatus
          label="instructor information"
          error
          retry={() => setPeopleAttempt((n) => n + 1)}
        />
      )}
      {peopleStatus === "loading" && <p role="status">Checking instructor availability…</p>}
      {catalog.checkoutStatus === "error" && (
        <CatalogStatus label="secure checkout availability" error retry={catalog.retry} />
      )}
      <FrontDeskHelp />
      {catalog.purchaseAvailability &&
      !canPurchase(catalog.purchaseAvailability, "lesson", "s3") ? (
        <aside role="status" className="mb-6 rounded-xl border border-line p-4">
          <h2 className="text-xl">Online lesson checkout temporarily unavailable</h2>
          <p>
            Lessons and development memberships cannot be purchased online until secure checkout is
            verified. You can review lessons and plans below. Cage availability remains on Book.
          </p>
        </aside>
      ) : null}
      {instructor && (
        <aside className="mb-5 rounded-xl border p-4">
          {instructorsLoaded && (
            <p>
              Requested instructor:{" "}
              <strong>
                {selectedInstructor?.name ??
                  "This instructor is not currently listed for online lessons."}
              </strong>
            </p>
          )}
          {instructorsLoaded && selectedInstructor && (
            <>
              <p className="text-sm">Choose a lesson to see times. Athlete eligibility is confirmed at checkout.</p>
              {view === "lessons" && (
                <ul className="mt-3 grid gap-1 sm:grid-cols-2">
                  {instructorLessons.filter((lesson) => !lesson.group).map((lesson) => (
                    <li key={lesson.id}>
                      <Link className="inline-flex min-h-11 items-center underline" to="/pay" search={{ kind: "lesson", id: lesson.id, instructor }}>
                        View times · {lesson.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          <a href="/training" className="inline-flex min-h-11 items-center underline">
            Choose any instructor
          </a>
        </aside>
      )}
      <div hidden={view === "plans"}>
        <section
          id="find-training"
          aria-label="Find my training"
          className="scroll-mt-40 rounded-2xl border border-line bg-paper-2 p-5"
        >
          <p className="text-xs font-semibold uppercase tracking-widest text-maroon">
            Your next session
          </p>
          <h2 className="mt-2 text-3xl">Find my training</h2>
          <p className="mt-2 text-muted">
            Choose your sport, age range and skill. Then select a lesson to review instructors and
            times. Youth lesson age is verified at checkout.
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <label className="font-semibold">
              Sport
              <select
                aria-label="Sport"
                className="office-control"
                value={sport}
                onChange={(e) => setSport(e.target.value)}
              >
                <option value="all">Both sports</option>
                <option value="baseball">Baseball</option>
                <option value="softball">Softball</option>
              </select>
            </label>
            <label className="font-semibold">
              Age on lesson date
              <select
                aria-label="Age on lesson date"
                className="office-control"
                value={agePath}
                onChange={(e) => setAgePath(e.target.value)}
              >
                <option value="all">Browse all ages</option>
                <option value="youth">11 or younger</option>
                <option value="older">12 or older</option>
              </select>
            </label>
            <label className="font-semibold">
              Skill to develop
              <select
                aria-label="Skill to develop"
                className="office-control"
                value={activeGroup || ""}
                onChange={(e) => setDiscipline(e.target.value)}
              >
                {!availableGroups.length && <option value="">No matching lessons</option>}
                {availableGroups.map((group) => (
                  <option key={group}>{group}</option>
                ))}
              </select>
            </label>
          </div>
          <p role="status" className="mt-4 rounded-lg bg-white p-3 text-sm">
            {agePath === "youth"
              ? "Youth lessons are for ages 11 and under. Choose an available youth lesson below."
              : "New to training? Just book a lesson. Your first lesson doubles as your assessment, at the normal lesson price."}
          </p>
          <div className="mt-3 flex flex-wrap gap-4">
            <a
              href="#lessons"
              className="inline-flex min-h-11 items-center font-semibold underline"
            >
              View matching lessons
            </a>
            <Link
              to="/training"
              search={{ view: "plans" }}
              className="inline-flex min-h-11 items-center underline"
            >
              Compare monthly plans
            </Link>
            <Link to="/instructors" className="inline-flex min-h-11 items-center underline">
              Meet the instructors
            </Link>
          </div>
        </section>

        <section
          hidden={agePath === "youth"}
          id="assessments"
          aria-label="New athletes"
          className="mt-8 scroll-mt-40 rounded-2xl bg-ink p-5 text-fg-inverse"
        >
          <h2 className="text-2xl">New here? Start with any lesson.</h2>
          <p className="mt-2 text-fg-soft">
            No separate assessment is required. Your first lesson doubles as your assessment, at the
            normal lesson price: your coach evaluates your current skills and recommends your next
            steps. Lessons, packages and monthly plans are all open from day one.
          </p>
        </section>

        <section id="lessons" className="mt-10 scroll-mt-40" aria-label="Lesson booking">
          <h2 className="text-3xl">Choose your lesson</h2>
          {sport !== "all" && peopleStatus === "loading" && (
            <p role="status">Loading instructors for this sport…</p>
          )}
          {instructorsLoaded && !lessons.length && (
            <p role="status" className="mt-3 rounded-xl border p-4">
              No lessons match these choices. Try another age range or sport, or{" "}
              <Link to="/contact" className="underline">
                ask the office for help
              </Link>
              .
            </p>
          )}
          <p className="mt-2 mb-5 text-sm text-muted">
            Explore a discipline, then choose your next session. No assessment is required; your
            first lesson doubles as your assessment, at the normal lesson price.
          </p>
          <div id="lesson-booking" className="mt-6 scroll-mt-40 rounded-xl border border-line p-5">
            <h3 className="text-xl">Ready to book? Choose your athlete.</h3>
            {user && loadingAthletes ? (
              <p role="status" className="mt-3">
                Checking your athletes…
              </p>
            ) : null}
            {athleteError ? (
              <p role="alert" className="mt-3 text-maroon">
                {athleteError}
              </p>
            ) : null}
            {!user ? (
              <p className="mt-3">
                <Link
                  to="/login"
                  search={{
                    next: instructor
                      ? `/training?instructor=${encodeURIComponent(instructor)}`
                      : "/training",
                  }}
                  className="font-semibold underline"
                >
                  Sign in
                </Link>{" "}
                to choose your athlete. You can browse lessons and compare plans before signing in.
              </p>
            ) : null}
            {user && !loadingAthletes && athletes.length === 0 ? (
              <p className="mt-3">
                <Link to="/family" className="font-semibold underline">
                  Add an athlete
                </Link>{" "}
                to your household before booking.
              </p>
            ) : null}
            {athletes.length > 0 ? (
              <AthleteSelector
                athletes={athletes}
                value={athleteId}
                onChange={setAthleteId}
                scope={athleteScope(scopeRole)}
              />
            ) : null}
          </div>
          <div
            role="tablist"
            aria-label="Lesson disciplines"
            className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-4"
          >
            {availableGroups.map((group) => (
              <button
                key={group}
                type="button"
                role="tab"
                id={`tab-${group.toLowerCase()}`}
                aria-selected={activeGroup === group}
                aria-controls={`lesson-${group.toLowerCase()}`}
                tabIndex={activeGroup === group ? 0 : -1}
                className={`min-h-12 rounded-lg border px-3 py-2 font-semibold ${activeGroup === group ? "border-maroon bg-maroon text-fg-inverse" : "border-line bg-paper-2"}`}
                onClick={() => setDiscipline(group)}
                onKeyDown={(event) => {
                  const index = availableGroups.indexOf(group);
                  const next =
                    event.key === "ArrowRight"
                      ? (index + 1) % availableGroups.length
                      : event.key === "ArrowLeft"
                        ? (index - 1 + availableGroups.length) % availableGroups.length
                        : event.key === "Home"
                          ? 0
                          : event.key === "End"
                            ? availableGroups.length - 1
                            : -1;
                  if (next < 0) return;
                  event.preventDefault();
                  setDiscipline(availableGroups[next]);
                  event.currentTarget.parentElement
                    ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
                    [next]?.focus();
                }}
              >
                {group}
              </button>
            ))}
          </div>
          {availableGroups.map((group) => (
            <section
              key={group}
              role="tabpanel"
              id={`lesson-${group.toLowerCase()}`}
              aria-labelledby={`tab-${group.toLowerCase()}`}
              hidden={activeGroup !== group}
              tabIndex={0}
              className="scroll-mt-40"
            >
              <h3 className="text-2xl">{group}</h3>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {lessons
                  .filter((item) => item.discipline === group && !item.group)
                  .map((item) => (
                    <ServiceCard
                      key={item.id}
                      item={item}
                      instructor={instructor}
                    />
                  ))}
              </div>
            </section>
          ))}
          <section id="youth-lessons" className="mt-6 rounded-xl bg-paper-2 p-5">
            <h3 className="text-xl">Youth lessons · 11U and under</h3>
            <p className="mt-2 text-sm text-muted">
              For players age 11 or younger on the lesson date. Choose a youth service above to see
              assigned instructors and available times.
            </p>
          </section>
        </section>
      </div>
      <section hidden={view !== "plans"} id="memberships" className="mt-12 scroll-mt-40">
        <p className="text-xs font-semibold tracking-[0.16em] text-maroon uppercase">
          Build consistency. Keep developing.
        </p>
        <h2 className="mt-2 text-3xl">Monthly training plans</h2>
        <Link to="/training" className="inline-flex min-h-11 items-center underline">
          Find a private lesson instead
        </Link>
        <p className="mt-2 text-sm text-muted">
          Compare coaching formats and choose the right fit. No assessment fee and no assessment
          required: your first session doubles as your assessment.
        </p>
        {planGroups.map((group) => {
          const plans = catalog.memberships.filter(group.matches);
          return plans.length ? (
            <section key={group.id} aria-label={group.name} className="mt-7">
              <h3 className="text-2xl">{group.name}</h3>
              <p className="mt-2 text-sm text-muted">{group.copy}</p>
              <div
                className={`mt-4 grid gap-4 ${group.id === "in-person" ? "lg:grid-cols-3" : "sm:grid-cols-2"}`}
              >
                {plans.map((plan) => (
                  <TrainingPlanCard
                    key={plan.id}
                    plan={plan}
                    availability={catalog.purchaseAvailability}
                    checkoutStatus={catalog.checkoutStatus}
                  />
                ))}
              </div>
            </section>
          ) : null;
        })}
        <details className="mt-6 rounded-xl border border-line p-4">
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold">
            Membership policies
          </summary>
          <ul className="mt-3 grid gap-2 text-sm text-muted">
            {MEMBERSHIP_RULES.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        </details>
        <PackagesVsPlans
          plansCheaper={plansCostLessPerSession(catalog.packages, catalog.memberships)}
        />
      </section>

      {view === "lessons" ? (
        <>
          <h2 className="mt-12 text-3xl">Session packages</h2>
          <PackagesVsPlans
            plansCheaper={plansCostLessPerSession(catalog.packages, catalog.memberships)}
          />
          <div className="mt-4 grid gap-3">
            {catalog.packages.map((pack) => (
              <article key={pack.id} className="rounded-2xl bg-paper-2 p-5 shadow-border">
                <h3 className="font-display text-2xl uppercase">{pack.name}</h3>
                <p className="mt-1 text-sm text-muted">
                  {pack.credits} credits · {pack.minutes} min · expires in {pack.expiresDays} days
                </p>
                <p className="mt-3 pd-num font-display text-3xl">{formatDollars(pack.price)}</p>
                {perSessionPrice(pack.price, pack.credits) !== undefined && (
                  <p className="mt-1 text-sm font-semibold">
                    {formatDollars(perSessionPrice(pack.price, pack.credits)!)} per session
                  </p>
                )}
                {user &&
                selectedAthlete &&
                canPurchase(catalog.purchaseAvailability, "package", pack.id) ? (
                  <Button asChild className="mt-4">
                    <Link to="/pay" search={{ kind: "package", id: pack.id }}>
                      Purchase {pack.credits} sessions · {formatDollars(pack.price)}
                    </Link>
                  </Button>
                ) : (
                  <Button disabled className="mt-4">
                    {canPurchase(catalog.purchaseAvailability, "package", pack.id)
                      ? "Select an athlete"
                      : "Package checkout temporarily unavailable"}
                  </Button>
                )}
              </article>
            ))}
          </div>
        </>
      ) : null}

      <section className="mt-12 rounded-2xl bg-ink p-5 text-fg-inverse">
        <h2 className="text-2xl">Looking for cage time?</h2>
        <p className="mt-2 text-sm text-fg-soft">
          Reserve indoor cage time for independent training or team practice. Explore hourly rentals
          and monthly cage passes.
        </p>
        <Button asChild className="mt-4">
          <Link to="/book">Book a cage</Link>
        </Button>
      </section>
    </div>
  );
}

/** Packages vs monthly plans, using only terms the catalog and checkout already enforce. */
function PackagesVsPlans({ plansCheaper }: { plansCheaper: boolean }) {
  return (
    <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2" data-testid="packages-vs-plans">
      <div className="rounded-xl border border-line p-4">
        <h3 className="text-lg font-semibold">Session packages</h3>
        <p className="mt-1 text-muted">
          Pay once, with no monthly commitment. Use the sessions on private lessons of the same
          length before the package expires (the validity window is shown on each package).
        </p>
      </div>
      <div className="rounded-xl border border-line p-4">
        <h3 className="text-lg font-semibold">Monthly plans</h3>
        <p className="mt-1 text-muted">
          Renew each month{plansCheaper ? " and cost less per session than packages" : ""}. Plans
          include a written plan, athlete profile, progress tracking, and one-session rollover.{" "}
          <a href="/training?view=plans#memberships" className="underline">
            Compare monthly plans
          </a>
        </p>
      </div>
    </div>
  );
}

type TrainingPlan = ReturnType<typeof useLiveCatalog>["memberships"][number];
type Availability = ReturnType<typeof useLiveCatalog>["purchaseAvailability"];
const groupPlan = (plan: TrainingPlan) => plan.id === "m4" || plan.tier === "group";
const remotePlan = (plan: TrainingPlan) =>
  plan.id === "m5" || plan.tier === "remote" || (plan.lessons === 0 && plan.remote > 0);
const planGroups = [
  {
    id: "in-person",
    name: "In-Person Training",
    copy: "Four coached sessions each month. No assessment fee: your first session doubles as your assessment.",
    matches: (p: TrainingPlan) => !groupPlan(p) && !remotePlan(p),
  },
  {
    id: "group",
    name: "Small-Group Training",
    copy: "Train with comparable pitchers in scheduled groups. Enrollment requires a published group schedule.",
    matches: groupPlan,
  },
  {
    id: "remote",
    name: "Remote Coaching",
    copy: "Programming and video feedback for training remotely. No assessment is required to enroll.",
    matches: (p: TrainingPlan) => !groupPlan(p) && remotePlan(p),
  },
];

export function TrainingPlanCard({
  plan,
  availability,
  checkoutStatus,
}: {
  plan: TrainingPlan;
  availability: Availability;
  checkoutStatus: string;
}) {
  const appearance = membershipFeatureAppearance({ featured: plan.featured });
  const featured = appearance.featured;
  const ready = canPurchase(availability, "membership", plan.id);
  const benefits = plan.includes.filter((line) => !/^Four (30|60|75)-minute/.test(line));
  const audience =
    plan.id === "m1"
      ? "For athletes building consistent training habits."
      : plan.id === "m2"
        ? "For athletes seeking longer sessions and deeper skill development."
        : plan.id === "m3"
          ? "For athletes combining in-person coaching and remote feedback."
          : plan.detail;
  return (
    <article
      data-featured={featured ? "true" : "false"}
      className={`flex min-w-0 flex-col rounded-2xl p-5 ${featured ? "bg-maroon text-fg-inverse ring-2 ring-powder ring-offset-2 ring-offset-paper" : "bg-paper-2 shadow-border"}`}
    >
      {featured && appearance.badge ? (
        <p className="w-fit rounded-full bg-powder px-3 py-1 text-xs font-bold text-navy">
          {appearance.badge}
        </p>
      ) : null}
      <h4 className="mt-1 font-display text-2xl uppercase">{plan.name}</h4>
      <p className={`mt-2 text-sm ${featured ? "text-fg-soft" : "text-muted"}`}>{audience}</p>
      <p className="mt-3 pd-num font-display text-3xl">
        {formatDollars(plan.price)}
        <span className="ml-1 font-sans text-base font-medium opacity-80">/mo</span>
      </p>
      <p className="mt-2 text-sm font-semibold">
        {plan.lessons > 0
          ? `${plan.lessons} ${groupPlan(plan) ? "group " : "coached "}sessions/month · ${plan.minutes} minutes each`
          : `${plan.remote} video reviews/month · remote programming`}
      </p>
      {perSessionPrice(plan.price, plan.lessons > 0 ? plan.lessons : plan.remote) !== undefined && (
        <p className="mt-1 text-sm">
          {formatDollars(perSessionPrice(plan.price, plan.lessons > 0 ? plan.lessons : plan.remote)!)}{" "}
          per {plan.lessons > 0 ? "session" : "video review"}
        </p>
      )}
      <ul
        className={`mt-3 grid gap-2 pl-4 text-sm list-disc ${featured ? "text-fg-soft" : "text-muted"}`}
      >
        {benefits.slice(0, 3).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <details className="mt-3 text-sm">
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold underline">
          Plan Details
        </summary>
        <p className="mt-2">{plan.detail}</p>
        {benefits.length > 3 && (
          <ul className="mt-2 list-disc space-y-2 pl-4">
            {benefits.slice(3).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
      </details>
      <div className="mt-auto pt-4">
        {ready ? (
          <Button
            asChild
            className="h-auto min-h-12 w-full whitespace-normal text-center"
            variant={featured ? "outline" : "primary"}
          >
            <Link to="/pay" search={{ kind: "membership", id: plan.id }}>
              Join {plan.name}
            </Link>
          </Button>
        ) : (
          <p className="text-sm">
            {groupPlan(plan)
              ? "Schedule not yet published"
              : availability || checkoutStatus === "error"
                ? "Online enrollment is temporarily unavailable."
                : null}
          </p>
        )}
      </div>
    </article>
  );
}

function ServiceCard({
  item,
  instructor,
}: {
  item: LessonService;
  instructor?: string;
}) {
  return (
    <article className="flex min-w-0 flex-col rounded-xl bg-paper-2 p-4 shadow-border">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h4 className="font-display text-xl uppercase">{item.name}</h4>
        <span className="shrink-0 pd-num font-display text-2xl">{formatDollars(item.price)}</span>
      </div>
      <p className="mt-2 text-sm text-muted">
        {item.minutes} min · {item.purpose}
      </p>
      {YOUTH_PRODUCTS.has(item.id) && (
        <p className="mt-3 text-sm font-semibold">11U & under</p>
      )}
      <div className="mt-auto pt-4">
        <Button asChild variant="maroon" className="h-auto min-h-12 w-full whitespace-normal">
          <Link
            to="/pay"
            search={{ kind: "lesson", id: item.id, instructor }}
            aria-label={`View available times for ${item.name}`}
          >
            View Available Times
          </Link>
        </Button>
      </div>
    </article>
  );
}
