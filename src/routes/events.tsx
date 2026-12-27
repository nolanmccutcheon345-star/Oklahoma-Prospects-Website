import { getPublicOperationalEvents } from "@/lib/coordinator/organization-events-api";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { pageHead } from "@/lib/seo";
import { getTrainingEvents, getEventFamily, startEventCheckout } from "@/lib/training-events-api";
import { submitSquarePayment } from "@/lib/commerce/api";
import { useCurrentUser } from "@/lib/auth/use-current-user";
import { SquareCard } from "@/components/commerce/square-card";
import { AddAthlete } from "@/components/commerce/athletes";
import { PageHero } from "@/components/page-hero";
import { TrainingNav } from "@/components/training-nav";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/pricing";
import { formatClockTime } from "@/lib/time-display";
import {
  campPurchase,
  campAgeLabel,
  campAgeError,
  eventTypes,
} from "@/lib/training-events-contracts";
import { publicEventTypeLabel, publicSportLabel } from "@/lib/public-labels";
import {
  thanksgivingGroup,
  thanksgivingDetailsSchema,
  thanksgivingEventAgeLabel,
} from "@/lib/thanksgiving-camp";
import { chicagoDate, chicagoInstant } from "@/lib/scheduling";
export const Route = createFileRoute("/events")({
  head: () =>
    pageHead(
      "/events",
      "Camps & Clinics",
      "Explore upcoming baseball and softball camps and clinics at Prospects Sports Academy.",
    ),
  component: EventsPage,
});
type Event = Awaited<ReturnType<typeof getTrainingEvents>>[number];
export function EventsPage() {
  const user = useCurrentUser(),
    [events, setEvents] = useState<Event[]>(),
    [operational, setOperational] = useState<
      Awaited<ReturnType<typeof getPublicOperationalEvents>>
    >([]),
    [error, setError] = useState(""),
    [operationalError, setOperationalError] = useState(""),
    [family, setFamily] = useState<Awaited<ReturnType<typeof getEventFamily>>>(),
    [selected, setSelected] = useState<Event>(),
    [month, setMonth] = useState(chicagoDate().slice(0, 7)),
    [day, setDay] = useState(""),
    [view, setView] = useState<"list" | "calendar">("list");
  useEffect(() => {
    let active = true;
    getTrainingEvents()
      .then((r) => {
        if (active) setEvents(r);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    getPublicOperationalEvents()
      .then((r) => {
        if (active) setOperational(r);
      })
      .catch(() => {
        if (active) setOperationalError("Other calendar events could not load. Camp registrations are unaffected.");
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    let active = true;
    setFamily(undefined);
    if (user)
      getEventFamily()
        .then((r) => {
          if (active) setFamily(r);
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    return () => {
      active = false;
    };
  }, [user?.id]);
  const registrationRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (selected) registrationRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [selected?.id]);
  const schedule = (e: Event) => [...e.operationalSessions, ...e.additionalSessions];
  const dates = new Set([
    ...(events || []).flatMap((e) => schedule(e).map((s) => s.date)),
    ...operational.flatMap((e) => e.sessions.map((s) => s.date)),
  ]);
  const shown = (events || []).filter(
    (e) =>
      view === "list" ||
      schedule(e).some((s) => s.date.startsWith(month) && (!day || s.date === day)),
  );
  const first = new Date(month + "-01T12:00:00Z"),
    count = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return (
    <main id="main" className="pb-10">
      <PageHero
        eyebrow="Prospects Sports Academy"
        title="Camps & Clinics."
        compact
        copy="Explore upcoming baseball and softball camps, clinics, and skills sessions. See dates, ages, pricing, and registration details."
      />
      <TrainingNav current="events" />
      <div className="mx-auto grid max-w-5xl gap-6 px-5 py-6">
        {error && (
          <p role="alert" className="text-maroon">
            {error}
          </p>
        )}
        <div className="flex gap-2" aria-label="Event view">
          <Button
            variant={view === "list" ? "maroon" : "outlineDark"}
            onClick={() => setView("list")}
          >
            Upcoming events
          </Button>
          <Button
            variant={view === "calendar" ? "maroon" : "outlineDark"}
            onClick={() => setView("calendar")}
          >
            Calendar
          </Button>
        </div>
        {view === "calendar" && (
          <section
            className="grid gap-3 rounded-2xl border bg-white p-3"
            aria-label="Upcoming events calendar"
          >
            <label>
              Calendar month
              <input
                aria-label="Calendar month"
                className="office-control w-full"
                type="month"
                value={month}
                onChange={(e) => {
                  if (e.target.value) {
                    setMonth(e.target.value);
                    setDay("");
                  }
                }}
              />
            </label>
            <div className="grid grid-cols-7 gap-1 text-center">
              {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
                <span key={d} className="text-xs">
                  {d}
                </span>
              ))}
              {Array.from({ length: first.getUTCDay() }, (_, i) => (
                <span key={"empty" + i} />
              ))}
              {Array.from({ length: count }, (_, i) => {
                const d = month + "-" + String(i + 1).padStart(2, "0"),
                  has = dates.has(d);
                return (
                  <button
                    key={d}
                    aria-label={`${d}${has ? " — events scheduled" : ""}`}
                    aria-pressed={day === d}
                    disabled={!has}
                    className={`min-h-11 rounded-lg text-sm ${day === d ? "bg-maroon text-white" : has ? "bg-powder font-bold" : "text-muted"}`}
                    onClick={() => setDay(day === d ? "" : d)}
                  >
                    {i + 1}
                    {has && <span className="block text-xs">●</span>}
                  </button>
                );
              })}
            </div>
            <p className="text-xs">
              Highlighted days have events. Select a day to see its camps and clinics. All times are
              Central Time.
            </p>
            {day && (
              <Button variant="outlineDark" onClick={() => setDay("")}>
                Show whole month
              </Button>
            )}
          </section>
        )}
        {!events ? (
          <p role="status" className="min-h-96">Loading events…</p>
        ) : !shown.length ? (
          <p className="rounded-xl border p-5">
            No upcoming events {view === "calendar" ? "in this selection" : "are published yet"}.
            Check back for camps and clinics.
          </p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {shown.map((e) => (
              <article
                key={e.id}
                className="grid content-start gap-3 rounded-2xl border border-line bg-white p-5"
              >
                <p className="text-xs font-semibold uppercase text-maroon">
                  {publicEventTypeLabel(eventTypes[e.type] || e.type)} · {publicSportLabel(e.sport)}
                </p>
                <h2 className="text-3xl">{e.name}</h2>
                <p className="whitespace-pre-wrap">{e.description}</p>
                <dl className="grid grid-cols-2 gap-3 rounded-xl bg-paper-2 p-4 text-sm">
                  <div>
                    <dt className="font-semibold">Ages</dt>
                    <dd>
                      {thanksgivingEventAgeLabel(e.id) ||
                        `${campAgeLabel(e)}${e.minAge !== undefined || e.maxAge !== undefined ? " on the first camp day" : ""}`}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold">Location</dt>
                    <dd>{e.location}</dd>
                  </div>
                  {e.pricingMode !== "days" && (
                    <div>
                      <dt className="font-semibold">Full camp</dt>
                      <dd>{formatMoney(e.priceCents)} per player</dd>
                    </div>
                  )}
                  {e.pricingMode !== "package" && e.dayPriceCents !== undefined && (
                    <div>
                      <dt className="font-semibold">Individual day</dt>
                      <dd>{formatMoney(e.dayPriceCents)} per player</dd>
                    </div>
                  )}
                </dl>
                {e.sessions.length > 2 ? (
                  <details className="rounded-lg border p-3">
                    <summary className="min-h-11 cursor-pointer font-semibold">
                      {e.sessions.length} sessions · {e.sessions[0]?.date} to{" "}
                      {e.sessions[e.sessions.length - 1]?.date} · View schedule
                    </summary>
                    <Sessions event={e} />
                  </details>
                ) : (
                  <Sessions event={e} />
                )}
                {!!e.additionalSessions.length && (
                  <div>
                    <h3 className="font-semibold">Additional office-enrolled sessions</h3>
                    <Sessions event={{ sessions: e.additionalSessions }} />
                    <p className="text-sm">
                      Contact Front Office to enroll. These sessions are separate from the camp
                      purchase.
                    </p>
                  </div>
                )}
                <p className="text-sm">
                  Coaches:{" "}
                  {e.coaches.map((c) => c.name).join(", ") ||
                    "Contact the office for coaching details"}
                </p>
                <Button
                  disabled={
                    e.status !== "published" ||
                    e.registrationOpen === false ||
                    e.remainingSeats === 0
                  }
                  onClick={() => setSelected(e)}
                >
                  {e.remainingSeats === 0
                    ? "Event full"
                    : e.status === "published" && e.registrationOpen !== false
                      ? "Register for This Camp"
                      : "Registration closed"}
                </Button>
              </article>
            ))}
          </div>
        )}
        {operationalError && <p role="status">{operationalError}</p>}
        {operational
          .filter(
            (e) =>
              view === "list" ||
              e.sessions.some((s) => s.date.startsWith(month) && (!day || s.date === day)),
          )
          .map((e) => (
            <article key={e.id} className="grid gap-3 rounded-2xl border bg-white p-5">
              <h2 className="text-3xl">{e.name}</h2>
              <p>{e.description}</p>
              <Sessions event={{ sessions: e.sessions }} />
              <p>
                Contact Front Office for enrollment. Online registration is not available for this
                event.
              </p>
            </article>
          ))}
        {selected && (
          <section
            className="rounded-2xl border-2 border-maroon bg-white p-5"
            ref={registrationRef}
            aria-label="Event registration"
          >
            <h2 className="text-3xl">Register for {selected.name}</h2>
            {!user ? (
              <p>
                <Link
                  className="inline-flex min-h-11 items-center underline"
                  to="/login"
                  search={{ next: "/events" }}
                >
                  Sign in to register your player
                </Link>
              </p>
            ) : (
              <EventRegistration
                key={selected.id + ":" + user.id}
                event={selected}
                family={family}
                name={user.displayName || ""}
                email={user.primaryEmail || ""}
                onAthleteSaved={getEventFamily}
              />
            )}
          </section>
        )}
        {!!family?.operationalEnrollments.length && (
          <section className="grid gap-3" aria-label="Office-enrolled sessions">
            <h2 className="text-3xl">Your office-enrolled sessions</h2>
            {family.operationalEnrollments.map((r, i) => (
              <article key={r.eventId + ":" + i} className="rounded-xl border bg-white p-4">
                <h3 className="text-xl">{r.title}</h3>
                <p>
                  {r.player} ·{" "}
                  {new Date(r.startsAt).toLocaleString("en-US", { timeZone: "America/Chicago" })} CT
                  · {r.status}
                </p>
                <p>{r.location}</p>
              </article>
            ))}
          </section>
        )}
        {family && (
          <section className="grid gap-3">
            <h2 className="text-3xl">Your player registrations</h2>
            {!family.registrations.length ? (
              <p>No confirmed event registrations yet.</p>
            ) : (
              family.registrations.map((r) => (
                <article key={r.id} className="rounded-xl border bg-white p-4">
                  <h3 className="text-xl">{r.title}</h3>
                  <p>
                    {r.player} · {r.status}
                  </p>
                  <Sessions
                    event={{
                      sessions: r.event.sessions,
                      operationalSessions: r.operationalSessions,
                    }}
                  />
                  <a
                    className="inline-flex min-h-11 items-center underline"
                    href={"/paid?order_id=" + encodeURIComponent(r.orderId)}
                  >
                    Payment and receipt
                  </a>
                </article>
              ))
            )}
          </section>
        )}
      </div>
    </main>
  );
}
function Sessions({
  event,
}: {
  event: {
    sessions: (Event["sessions"][number] & { location?: string; status?: string })[];
    operationalSessions?: Event["operationalSessions"];
  };
}) {
  return (
    <ul className="grid gap-1 text-sm">
      {(event.operationalSessions || event.sessions).map((s, i) => (
        <li key={i}>
          {new Date(s.date + "T12:00:00Z").toLocaleDateString("en-US", {
            weekday: "short",
            month: "short",
            day: "numeric",
            year: "numeric",
            timeZone: "UTC",
          })}{" "}
          · {formatClockTime(s.start)}–{formatClockTime(s.end)} CT{" "}
          {s.location ? " · " + s.location : ""}
          {s.status === "cancelled" ? " · Delivery cancelled" : ""}
        </li>
      ))}
    </ul>
  );
}
export function EventRegistration({
  event,
  family,
  name,
  email,
  onCheckoutPrepared,
  onAthleteSaved,
}: {
  event: Event;
  family?: Awaited<ReturnType<typeof getEventFamily>>;
  name: string;
  email: string;
  onCheckoutPrepared?: () => void;
  onAthleteSaved?: () => Promise<Awaited<ReturnType<typeof getEventFamily>>>;
}) {
  const [player, setPlayer] = useState(""),
    [linkedFamily, setLinkedFamily] = useState<Awaited<ReturnType<typeof getEventFamily>>>(),
    [athleteSaved, setAthleteSaved] = useState(false),
    [consent, setConsent] = useState(false),
    [option, setOption] = useState<"package" | "days">(
      event.pricingMode === "days" || (event.pricingMode === "both" && event.packageOpen === false)
        ? "days"
        : "package",
    ),
    [dates, setDates] = useState<string[]>([]),
    [parentName, setParentName] = useState(name),
    [parentPhone, setParentPhone] = useState(""),
    [sport, setSport] = useState<"Baseball" | "Softball">("Baseball"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [prepared, setPrepared] = useState<Awaited<ReturnType<typeof startEventCheckout>>>();
  const request = useRef(crypto.randomUUID());
  const group = thanksgivingGroup(event.id);
  const details = group
    ? thanksgivingDetailsSchema.safeParse({ parentName, parentPhone, sport, ageGroup: group.value })
    : undefined;
  let purchase: ReturnType<typeof campPurchase> | undefined;
  try {
    purchase = campPurchase(event, { option, dates });
  } catch {
    /* A day selection is required before checkout. */
  }
  const currentFamily = linkedFamily ?? family;
  const ageError = player
    ? campAgeError(event, currentFamily?.players.find((p) => p.id === player)?.birthDate)
    : "";
  const changeChoice = () => {
    setConsent(false);
    setError("");
    request.current = crypto.randomUUID();
  };
  return (
    <div className="mt-4 grid gap-4">
      <p>
        {thanksgivingEventAgeLabel(event.id) ||
          `${campAgeLabel(event)}${event.minAge !== undefined || event.maxAge !== undefined ? " on the first camp day" : ""}`}
      </p>
      <Sessions event={event} />
      {group && (
        <fieldset disabled={busy || !!prepared} className="grid gap-3 rounded-xl bg-paper-2 p-4">
          <legend className="font-semibold">Parent contact & player sport</legend>
          <label>
            Parent or guardian name
            <input
              required
              className="office-control w-full"
              name="parentName"
              autoComplete="name"
              maxLength={120}
              value={parentName}
              onChange={(e) => {
                setParentName(e.target.value);
                changeChoice();
              }}
            />
          </label>
          <label>
            Parent email
            <input className="office-control w-full" type="email" value={email} readOnly />
            <span className="text-sm">Confirmation goes to your verified account email.</span>
          </label>
          <label>
            Parent phone
            <input
              required
              className="office-control w-full"
              type="tel"
              name="parentPhone"
              autoComplete="tel"
              maxLength={30}
              value={parentPhone}
              onChange={(e) => {
                setParentPhone(e.target.value);
                changeChoice();
              }}
            />
          </label>
          <label>
            Player sport
            <select
              className="office-control w-full"
              value={sport}
              onChange={(e) => {
                setSport(e.target.value as "Baseball" | "Softball");
                changeChoice();
              }}
            >
              <option>Baseball</option>
              <option>Softball</option>
            </select>
          </label>
          {!details?.success && (
            <p className="text-sm">
              Enter a parent or guardian name and a phone number with at least 10 digits to
              continue.
            </p>
          )}
          <p className="text-sm">
            Player name and age come from the household player selected below. Parent contact
            details stay in the authorized office. Card details are handled by Square.
          </p>
        </fieldset>
      )}
      <p>
        {event.location} ·{" "}
        {purchase
          ? formatMoney(purchase.totalCents) + " total per player"
          : "Select camp days to see your total"}
      </p>
      {group && purchase && (
        <p className="rounded-xl border border-line p-4 text-sm">
          Full refund with at least 24 hours’ cancellation notice before the first selected session.
          For this selection, give notice by{" "}
          <strong>
            {new Date(
              Math.min(...purchase.sessions.map((s) => +chicagoInstant(s.date, s.start))) -
                24 * 60 * 60 * 1000,
            ).toLocaleString("en-US", {
              timeZone: "America/Chicago",
              dateStyle: "full",
              timeStyle: "short",
            })}{" "}
            Central Time
          </strong>
          . After that, no refund. Contact Steve at{" "}
          <a className="underline" href="tel:+19187602719">
            (918) 760-2719
          </a>
          .
        </p>
      )}
      {event.pricingMode === "both" && (
        <fieldset disabled={!!prepared || busy} className="grid gap-2">
          <legend className="font-semibold">How would you like to register?</legend>
          <label className="flex min-h-11 items-center gap-3">
            <input
              type="radio"
              name="camp-option"
              checked={option === "package"}
              disabled={event.packageOpen === false}
              onChange={() => {
                setOption("package");
                setDates([]);
                changeChoice();
              }}
            />
            Full camp · {formatMoney(event.priceCents)}
            {event.packageOpen === false ? " — unavailable" : ""}
          </label>
          <label className="flex min-h-11 items-center gap-3">
            <input
              type="radio"
              name="camp-option"
              checked={option === "days"}
              onChange={() => {
                setOption("days");
                changeChoice();
              }}
            />
            Choose days · {formatMoney(event.dayPriceCents || 0)} per day
          </label>
        </fieldset>
      )}
      {option === "days" && (
        <fieldset disabled={!!prepared || busy} className="grid gap-2">
          <legend className="font-semibold">
            Select your camp days · {formatMoney(event.dayPriceCents || 0)} each
          </legend>
          {[...new Set(event.sessions.map((s) => s.date))].sort().map((date) => {
            const availability = event.availability?.find((a) => a.date === date);
            const unavailable =
              availability && (availability.remainingSeats === 0 || !availability.open);
            return (
              <label key={date} className="flex min-h-11 items-center gap-3 rounded border p-3">
                <input
                  type="checkbox"
                  checked={dates.includes(date)}
                  disabled={!!unavailable}
                  onChange={(e) => {
                    setDates(e.target.checked ? [...dates, date] : dates.filter((d) => d !== date));
                    changeChoice();
                  }}
                />
                <span>
                  {event.operationalSessions
                    .filter((s) => s.originalDate === date)
                    .map((s) => s.date)
                    .filter((d, i, a) => a.indexOf(d) === i)
                    .join(", ")}{" "}
                  ·{" "}
                  {event.operationalSessions
                    .filter((s) => s.originalDate === date)
                    .map((s) => formatClockTime(s.start) + "–" + formatClockTime(s.end) + " CT")
                    .join(", ")}
                  {unavailable ? " — unavailable" : ""}
                </span>
              </label>
            );
          })}
        </fieldset>
      )}
      <p className="whitespace-pre-wrap">{event.policy}</p>
      {athleteSaved && <p role="status">Athlete saved. You can continue registration below.</p>}
      {!currentFamily ? (
        <p>Loading linked players…</p>
      ) : !currentFamily.players.length ? (
        <section className="grid gap-3 rounded-xl border-2 border-maroon p-4" aria-label="Add your athlete">
          <h3 className="text-xl font-semibold">No athletes linked to this account yet</h3>
          <p>
            Already on a Prospects team or registered for a previous program? Do not add your
            athlete again. Front Office can help connect your existing record and waiver.
          </p>
          <Button asChild variant="outlineDark">
            <a href="tel:+19189228114">Call Front Office · (918) 922-8114</a>
          </Button>
          <h4 className="font-semibold">First time with Prospects?</h4>
          <p>Only add a new athlete if they do not already have a Prospects record.</p>
          {onAthleteSaved ? (
            <AddAthlete
              onSaved={async (id) => {
                const updated = await onAthleteSaved();
                if (!updated.players.some((p) => p.id === id)) {
                  throw new Error("Saved athlete is not yet available in your family.");
                }
                setLinkedFamily(updated);
                setPlayer(id);
                setAthleteSaved(true);
                changeChoice();
              }}
            />
          ) : (
            <Button asChild>
              <a href="/family">Add a player in your family account</a>
            </Button>
          )}
        </section>
      ) : (
        <>
          <label>
            Player
            <select
              className="office-control w-full"
              disabled={!!prepared}
              value={player}
              onChange={(e) => {
                setPlayer(e.target.value);
                request.current = crypto.randomUUID();
              }}
            >
              <option value="">Choose your player</option>
              {currentFamily.players.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <p className="text-sm">
            Existing athlete missing from this list? Do not create a duplicate.{" "}
            <a className="inline-flex min-h-11 items-center underline" href="tel:+19189228114">
              Call Front Office at (918) 922-8114
            </a>{" "}
            for help connecting their existing record.
          </p>
          {ageError && (
            <p role="alert">
              {ageError}{" "}
              <a className="underline" href="/family">
                Manage players
              </a>
            </p>
          )}
          <label className="flex gap-3">
            <input
              type="checkbox"
              disabled={!!prepared}
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />
            <span>
              I accept the event registration and cancellation policy shown above. Registration is
              confirmed only after successful payment.
            </span>
          </label>
          <p className="text-sm">
            Checkout lasts ten minutes. Do not open another checkout for this player while payment
            is pending.
          </p>
          <Button
            disabled={
              !player ||
              !!ageError ||
              !consent ||
              !purchase ||
              busy ||
              !!prepared ||
              (group && !details?.success)
            }
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                setPrepared(
                  await startEventCheckout({
                    data: {
                      thanksgivingDetails: details?.success ? details.data : undefined,
                      eventId: event.id,
                      athleteId: player,
                      revision: event.revision,
                      requestId: request.current,
                      consent: true,
                      option,
                      dates: option === "days" ? dates : undefined,
                    },
                  }),
                );
                onCheckoutPrepared?.();
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Preparing checkout…" : "Continue to secure payment"}
          </Button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {prepared?.square && (
        <SquareCard
          config={prepared.square}
          amountCents={prepared.totalCents}
          expiresAt={prepared.holdUntil}
          name={name}
          email={email}
          onToken={async (sourceId, attemptId) => {
            const r = await submitSquarePayment({
              data: { orderId: prepared.orderId, sourceId, attemptId },
            });
            if (r.url) window.location.assign(r.url);
            return r;
          }}
        />
      )}
    </div>
  );
}
