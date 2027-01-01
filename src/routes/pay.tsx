import { AthleteSelector, athleteScope } from "@/components/pd/athlete-selector";
import {PlayerBirthdays} from '@/components/commerce/player-birthdays';
import { AddAthlete } from "@/components/commerce/athletes";
import { GuestLessonTimes } from "@/components/commerce/guest-lesson-times";
import { checkoutLessonService, distinctLessonInstructors } from "@/lib/commerce/coach-services";
import { pageHead } from "@/lib/seo";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { checkoutParty, checkoutReturnPath, parsePaySearch, parseLaneIds } from "@/lib/pay";
import {
  getCheckoutContext,
  getCheckoutQuote,
  startCheckout,
  submitSquarePayment,
} from "@/lib/commerce/api";
import { calculateQuote, type CheckoutInput, type Quote } from "@/lib/commerce/contracts";
import { eligibility, formatMoney } from "@/lib/pricing";
import { chicagoDate, slotsFor } from "@/lib/scheduling";
import { useCurrentUser } from "@/lib/auth/use-current-user";
import { SquareCard } from "@/components/commerce/square-card";
import { CANCEL_POLICY, CLUB } from "@/lib/club";
import { checkoutScopeCustomerNotice } from "@/lib/commerce/square-config";

export const Route = createFileRoute("/pay")({
  head: () =>
    pageHead("/pay", "Checkout", "Review your server-calculated order and payment details.", true),
  validateSearch: parsePaySearch,
  component: PayPage,
});
function PayPage() {
  const search = Route.useSearch();
  const user = useCurrentUser();
  const [context, setContext] = useState<Awaited<ReturnType<typeof getCheckoutContext>> | null>(
    null,
  );
  const [lessonSport,setLessonSport]=useState<"baseball"|"softball"|"">("");
  const [athleteId, setAthleteId] = useState("");
  const [coachId, setCoachId] = useState(search.instructor || "");
  useEffect(()=>{setCoachId(search.instructor||" ".trim());},[search.instructor]);
  const [autoAssignCoach, setAutoAssignCoach] = useState(false);
  const [assigningCoach, setAssigningCoach] = useState(false);
  const [autoCoachError, setAutoCoachError] = useState("");
  const autoCoachAttempt = useRef(0);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const playerName = "",
    birthDate = "";
  const [date, setDate] = useState(search.date || chicagoDate());
  const dateChosen = useRef(Boolean(search.date));
  const [time, setTime] = useState(search.time || "");
  const [household, setHousehold] = useState(checkoutParty(search).household);
  const [count, setCount] = useState(checkoutParty(search).count);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [discountText, setDiscountText] = useState("");
  const [discountError, setDiscountError] = useState("");
  const [applyingDiscount, setApplyingDiscount] = useState(false);
  const [discountPreview, setDiscountPreview] = useState<{
    key: string;
    code: string;
    quote: Quote;
  } | null>(null);
  const discountRequest = useRef(0);
  const [slotError, setSlotError] = useState("");
  const [slots, setSlots] = useState<{ value: string; label: string }[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [nextAvailable, setNextAvailable] = useState<{ date: string } | null>(null);
  const [dateNotice, setDateNotice] = useState("");
  const [prepared, setPrepared] = useState<Awaited<ReturnType<typeof startCheckout>> | null>(null);
  const requestId = useRef(crypto.randomUUID());
  const paymentLock = useRef(false);
  useEffect(() => {
    setName(user?.displayName || "");
    setEmail(user?.primaryEmail || "");
  }, [user?.id, user?.displayName, user?.primaryEmail]);
  useEffect(() => {
    let active = true;
    const refresh = () => getCheckoutContext()
      .then((value) => {
        if (active) {
          setContext(value);
          if (value.athletes.length === 1) setAthleteId(value.athletes[0].id);
        }
      })
      .catch((e) => {
        if (active)
          setError(e instanceof Error ? e.message : "Checkout could not load. Please try again.");
      });
    refresh();
    window.addEventListener('focus',refresh);
    window.addEventListener('player-profile-updated',refresh);
    return () => { active=false; window.removeEventListener('focus',refresh);window.removeEventListener('player-profile-updated',refresh); };
  }, [user?.id]);
  const product = context?.products.find((p) => p.id === search.id);
  const assessed = context?.athletes.find((a) => a.id === athleteId)?.assessmentComplete === true;
  const kind = (search.kind || "lesson") as CheckoutInput["kind"];
  const enrollmentHelp =
    product?.id === "m4" || product?.id === "s6"
      ? "Small-group enrollment opens when the weekly schedule is published."
      : "";
  const locked = product ? eligibility(kind, product.id, assessed).locked : false;
  const scopeNotice = product
    ? checkoutScopeCustomerNotice(context?.square?.checkoutScope, product.kind)
    : null;
  const input = useMemo<CheckoutInput>(
    () => ({
      requestId: requestId.current,
      productId: search.id || "",
      kind,
      athleteId: athleteId || undefined,
      sport: lessonSport || undefined,
      coachId: coachId || undefined,
      date,
      time,
      duration: kind === "cage" ? search.minutes || 60 : undefined,
      laneIds: parseLaneIds(search.cages),
      athleteCount: count,
      household,
      consent,
      email,
      name,
      playerName: playerName || undefined,
      playerBirthDate: birthDate || undefined,
    }),
    [
      search.id,
      kind,
      athleteId,
      lessonSport,
      coachId,
      date,
      time,
      search.minutes,
      search.cages,
      count,
      household,
      consent,
      email,
      name,
      playerName,
      birthDate,
    ],
  );
  const baseQuote = useMemo<Quote | null>(() => {
    if (!product || !context || locked || enrollmentHelp) return null;
    try {
      return calculateQuote(
        input,
        product,
        assessed,
        context.products,
        false,
      );
    } catch {
      return null;
    }
  }, [product, context, input, assessed, locked, enrollmentHelp]);
  // A result from an older basket or code can never supply the displayed/payment total.
  const discountKey = JSON.stringify({ ...input, requestId: undefined, consent: undefined });
  const normalizedCode = discountText.trim().toUpperCase();
  const applied =
    discountPreview?.key === discountKey && discountPreview.code === normalizedCode
      ? discountPreview
      : null;
  const quote = applied?.quote || baseQuote;
  async function applyCode() {
    const generation = ++discountRequest.current;
    setApplyingDiscount(true);
    setDiscountError("");
    setDiscountPreview(null);
    try {
      const result = await getCheckoutQuote({
        data: { ...input, requestId: requestId.current, discountCode: normalizedCode },
      });
      if (generation === discountRequest.current)
        setDiscountPreview({ key: discountKey, code: normalizedCode, quote: result.quote });
    } catch (e) {
      if (generation === discountRequest.current)
        setDiscountError(e instanceof Error ? e.message : "Could not apply this code.");
    } finally {
      if (generation === discountRequest.current) setApplyingDiscount(false);
    }
  }
  useEffect(() => {
    requestId.current = crypto.randomUUID();
  }, [
    athleteId,
    coachId,
    date,
    time,
    count,
    household,
    email,
    name,
    playerName,
    birthDate,
    search.id,
    search.minutes,
    search.cages,
    normalizedCode,
    applied?.quote.discount?.version,
  ]);
  const hasValidContact = Boolean(name.trim() && email.includes("@"));
  useEffect(() => {
    let cancelled = false;
    setSlots([]);
    setNextAvailable(null);
    setSlotError("");
    setLoadingSlots(false);
    if (!quote?.needsSlot || !user || !hasValidContact || (kind !== "cage" && (!coachId || !athleteId))) return;
    setLoadingSlots(true);
    const timer = window.setTimeout(() => {
      getCheckoutQuote({ data: { ...input, requestId: requestId.current } })
        .then((result) => {
          if (!cancelled) {
            if (kind !== "cage" && !dateChosen.current && !result.slots.length && result.nextAvailable) {
              setDate(result.nextAvailable.date);
              setTime("");
              setDateNotice("Showing this instructor’s next available date. Choose a start time below.");
            } else {
              setSlots(result.slots);
              setNextAvailable(result.nextAvailable || null);
            }
          }
        })
        .catch((e) => {
          if (!cancelled)
            setSlotError(e instanceof Error ? e.message : "Available times could not load.");
        })
        .finally(() => {
          if (!cancelled) setLoadingSlots(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // Time selection and consent do not change which slots are available.
  }, [
    context,
    user?.id,
    quote?.duration,
    quote?.needsSlot,
    date,
    coachId,
    athleteId,
    hasValidContact,
    playerName,
    birthDate,
    count,
    household,
    kind,
    search.cages,
  ]);
  /** Choose only a coach whose service and slots pass live server-side checks. */
  async function chooseAvailableCoach(forDate: string) {
    const generation = ++autoCoachAttempt.current;
    setAutoCoachError("");
    setCoachId("");
    setTime("");
    setSlots([]);
    if (!context || !quote || !user || kind === "cage") {
      setAutoCoachError("Sign in, select an athlete, and choose a coaching service first.");
      return;
    }
    if (!name.trim() || !email.includes("@")) {
      setAutoCoachError("Enter your name and email before assigning a coach.");
      return;
    }
    const serviceId = checkoutLessonService(quote);
    const qualified = context.coaches
      .filter((coach) => coach.serviceIds.includes(serviceId))
      .sort((a, b) => a.id.localeCompare(b.id));
    if (!qualified.length) {
      setAutoCoachError("No coach is assigned to this lesson type yet.");
      return;
    }
    setAssigningCoach(true);
    let nearest: { coachId: string; date: string } | null = null;
    try {
      for (const coach of qualified) {
        try {
          const result = await getCheckoutQuote({
            data: { ...input, date: forDate, time: undefined, coachId: coach.id, requestId: crypto.randomUUID() },
          });
          if (generation !== autoCoachAttempt.current) return;
          if (result.slots.length > 0) {
            setCoachId(coach.id);
            return;
          }
          if (result.nextAvailable && (!nearest || result.nextAvailable.date < nearest.date))
            nearest = { coachId: coach.id, date: result.nextAvailable.date };
        } catch {
          // An unqualified/unavailable coach cannot be selected; try the next.
        }
      }
      if (generation === autoCoachAttempt.current && nearest) {
        setCoachId(nearest.coachId);
        if (!dateChosen.current) setDate(nearest.date);
        return;
      }
      if (generation === autoCoachAttempt.current)
        setAutoCoachError("No qualified coach has available times that day. Choose a different date.");
    } finally {
      if (generation === autoCoachAttempt.current) setAssigningCoach(false);
    }
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (paymentLock.current) return;
    paymentLock.current = true;
    setBusy(true);
    setError("");
    try {
      if (normalizedCode && !applied)
        throw new Error("Apply your discount code or remove it before continuing.");
      const result = await startCheckout({
        data: {
          ...input,
          requestId: requestId.current,
          discountCode: applied?.code,
          discountVersion: applied?.quote.discount?.version,
        },
      });
      if (result.totalCents !== quote?.totalCents)
        throw new Error(
          "Your price changed. Refresh checkout and review the new total before paying.",
        );
      setPrepared(result);
      setBusy(false);
      paymentLock.current = false;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Checkout did not open. Please retry.");
      setBusy(false);
      paymentLock.current = false;
    }
  }
  const guestLesson = !user && kind === "lesson" && product?.kind === "lesson" && !enrollmentHelp;
  const guestCoaches = guestLesson
    ? distinctLessonInstructors(
        (context?.coachAvailability ?? []).filter((coach) => coach.serviceIds.includes(product.id)),
        coachId,
      )
    : [];
  const needsAthlete = kind !== "cage" && kind !== "cage-plan";
  const needsFirstAthlete = Boolean(
    user && needsAthlete && context && context.athletes.length === 0 && !enrollmentHelp,
  );
  const recurring = quote?.recurring || kind === "membership" || kind === "cage-plan";
  return (
    <main id="main" className="mx-auto max-w-3xl px-5 py-8">
      <p className="eyebrow">{CLUB.name}</p>
      <h1 className="mt-2 text-4xl">
        {recurring ? "Start your membership" : "Review your booking"}
      </h1>
      {!context && !error ? (
        <p role="status" className="py-6">
          Loading secure checkout…
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="my-4 rounded-xl border border-maroon p-4 text-maroon">
          {error}
        </p>
      ) : null}
      {context && !product ? (
        <p className="py-6">
          Choose a product on{" "}
          <Link className="underline" to="/book">
            Book
          </Link>{" "}
          or{" "}
          <Link className="underline" to="/training">
            Train
          </Link>{" "}
          to continue.
        </p>
      ) : null}
      {prepared && prepared.totalCents > prepared.chargeCents ? (
        <p className="my-4">
          First pay {formatMoney(prepared.chargeCents)} for the membership, then the separate{" "}
          {formatMoney(prepared.totalCents - prepared.chargeCents)} first-month fee. Both payments
          must succeed before booking confirmation.
        </p>
      ) : null}
      {prepared && context?.square ? (
        <div className="my-6 grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="font-semibold">
              Total to pay: {formatMoney(prepared.totalCents)}
              {applied ? ` · ${applied.code} applied` : ""}
            </p>
            <div className="flex flex-wrap gap-3 text-sm">
              <Button
                type="button"
                variant="outlineDark"
                onClick={() => {
                  setPrepared(null);
                  setError("");
                  requestId.current = crypto.randomUUID();
                }}
              >
                Change selection
              </Button>
              <Link to="/family" className="inline-flex min-h-11 items-center underline">
                Billing history
              </Link>
            </div>
          </div>
          <SquareCard
            config={context.square}
            amountCents={prepared.chargeCents}
            recurring={prepared.recurring}
            expiresAt={prepared.holdUntil}
            email={email}
            name={name}
            onToken={async (sourceId, attemptId) => {
              const result = await submitSquarePayment({
                data: { orderId: prepared.orderId, sourceId, attemptId },
              });
              if (result.url) window.location.assign(result.url);
              return result;
            }}
          />
        </div>
      ) : null}
      {user && needsAthlete && !prepared ? <PlayerBirthdays /> : null}
      {guestLesson && product ? (
        <div className="mt-6 grid gap-4">
          <h2 className="text-3xl">{product.name}</h2>
          <p>{product.minutes} minutes · {formatMoney(Math.round(product.price * 100))}</p>
          <GuestLessonTimes
            key={product.id}
            productId={product.id}
            coachId={coachId || (guestCoaches.length === 1 ? guestCoaches[0].id : "")}
            coaches={guestCoaches}
            initialDate={search.date}
            onChangeCoach={setCoachId}
          />
        </div>
      ) : null}
      {needsFirstAthlete && !prepared ? (
        <section className="mt-6 grid gap-3 rounded-xl border p-4" aria-label="Add an athlete for this checkout">
          <p>Add your first athlete here to continue without losing your selection.</p>
          <AddAthlete
            onSaved={async () => {
              const updated = await getCheckoutContext();
              setContext(updated);
              if (updated.athletes.length === 1) setAthleteId(updated.athletes[0].id);
            }}
          />
        </section>
      ) : null}
      {product && !prepared && !guestLesson && !needsFirstAthlete ? (
        <form onSubmit={submit} className="mt-6 grid gap-5">
          <article className="rounded-2xl bg-ink p-5 text-white">
            <h2 className="text-3xl">{product.name}</h2>
            <p className="mt-2">
              {quote ? formatMoney(quote.totalCents) : formatMoney(Math.round(product.price * 100))}
              {recurring ? (enrollmentHelp ? " per month" : " first month") : ""}
            </p>
            {quote?.lines.map((line) => (
              <p key={line.label} className="mt-2 text-powder">
                {line.label}: {formatMoney(line.cents)}
              </p>
            ))}
            {quote?.teamRate ? (
              <p className="mt-2 text-powder">
                Team rate applies to three or more athletes, three or more spaces, or non-household
                use. Fielding has its own hourly rate, included in your total.
              </p>
            ) : null}
            {recurring && quote ? (
              <p className="mt-3">
                Then {formatMoney(quote.regularCents)} per month, renewing monthly until you cancel.
                Your billing cycle starts when payment succeeds; the next billing date is one month
                later and appears in your billing history.
              </p>
            ) : null}
          </article>
          {!user ? (
            <section
              className="grid gap-3 rounded-xl border-2 border-maroon bg-paper-2 p-4"
              aria-label="Sign in required before payment"
            >
              <p className="font-semibold">
                Sign in or create a parent account to complete payment.
              </p>
              <p className="text-sm text-muted">
                Your selection is saved and you will return right here after signing in.
              </p>
              <div>
                <Button asChild className="w-full sm:w-auto">
                  <Link
                    to="/login"
                    search={{
                      next: checkoutReturnPath({
                        ...search,
                        kind,
                        date,
                        time,
                        use: household ? "household" : "team",
                        athleteCount: count,
                      }),
                    }}
                  >
                    Sign in or create an account
                  </Link>
                </Button>
              </div>
            </section>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-1">
              Parent / account name
              <input
                className="rounded-lg border p-3"
                autoComplete="name"
                required
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="grid gap-1">
              Email
              <input
                className="rounded-lg border p-3"
                type="email"
                autoComplete="email"
                required
                value={email}
                readOnly={Boolean(user?.primaryEmail)}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
          </div>
          {needsAthlete && context?.athletes.length ? (
            <AthleteSelector athletes={context.athletes} value={athleteId} onChange={setAthleteId} scope={athleteScope(context.athleteScopeRole)} />
          ) : null}
          {needsAthlete && !context?.athletes.length ? (
            <p>
              <Link to="/family" className="underline">
                Add your athlete in the family portal
              </Link>{" "}
              before checkout.
            </p>
          ) : null}
          {enrollmentHelp ? (
            <div className="rounded-xl border p-4" role="status">
              <p>{enrollmentHelp}</p>
            </div>
          ) : null}
          {kind!=="cage"&&kind!=="cage-plan"&&<label className="grid gap-1">Lesson sport<select className="rounded-lg border p-3" value={lessonSport} onChange={e=>setLessonSport(e.target.value as "baseball"|"softball"|"")}><option value="">Use player profile (single-sport only)</option><option value="baseball">Baseball</option><option value="softball">Softball</option></select></label>}
          {locked ? (
            <div className="rounded-xl border border-maroon p-4" role="status">
              <p>This option is not available for this athlete. Choose another lesson or plan.</p>
              <Button className="mt-3" asChild>
                <Link to="/training">Browse lessons</Link>
              </Button>
            </div>
          ) : null}
          {kind === "cage" || kind === "cage-plan" ? (
            <fieldset className="grid gap-3">
              <legend className="font-semibold">Who is training?</legend>
              <label className="grid gap-1">
                Number of athletes
                <input
                  className="rounded-lg border p-3"
                  type="number"
                  min={1}
                  max={100}
                  value={count}
                  onChange={(e) => setCount(Number(e.target.value))}
                />
              </label>
              <label className="flex min-h-11 items-center gap-3">
                <input
                  type="checkbox"
                  className="size-5"
                  checked={household}
                  onChange={(e) => setHousehold(e.target.checked)}
                />
                <span>
                  This is for one or two athletes from our household. Cage passes cannot be used for
                  team practices.
                </span>
              </label>
            </fieldset>
          ) : null}
          {quote?.needsSlot && !locked ? (
            <fieldset className="grid min-w-0 gap-4">
              <legend className="font-semibold">
                Choose your available time · {quote.duration} minutes
              </legend>
              {kind !== "cage" ? (
                <label className="grid gap-1">
                  Instructor
                  <select
                    className="rounded-lg border p-3"
                    required
                    value={coachId}
                    onChange={(e) => {
                      ++autoCoachAttempt.current;
                      setAutoAssignCoach(false);
                      setAssigningCoach(false);
                      setAutoCoachError("");
                      setCoachId(e.target.value);
                      setTime("");
                      setDateNotice("");
                    }}
                  >
                    <option value="">Select an instructor</option>
                    {distinctLessonInstructors(
                      (context?.coaches ?? []).filter((c) => c.serviceIds.includes(checkoutLessonService(quote))),
                      coachId,
                      new Set(context?.coachAvailability
                        .filter((c) => c.serviceIds.includes(checkoutLessonService(quote)))
                        .map((c) => c.id)),
                    ).map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                </label>
              ) : null}
              {kind !== "cage" && coachId && context && !context.coachAvailability.some(c=>c.id===coachId&&c.serviceIds.includes(checkoutLessonService(quote)))?<p role="status">This instructor is assigned to this lesson, but has no published hours long enough for it. Ask the instructor or Front Office to publish availability.</p>:null}
              {kind !== "cage" && context && !context.coaches.some(c=>c.serviceIds.includes(checkoutLessonService(quote))) ? <p role="status">No instructor is assigned to this service yet. Contact Front Office to check the service assignment.</p> : null}
              {kind !== "cage" ? (
                <label className="flex min-h-11 items-center gap-3 rounded-lg border border-line bg-paper-2 p-3">
                  <input
                    type="checkbox"
                    className="size-5 shrink-0"
                    checked={autoAssignCoach}
                    disabled={assigningCoach}
                    onChange={(event) => {
                      const enabled = event.target.checked;
                      ++autoCoachAttempt.current;
                      setAutoAssignCoach(enabled);
                      setAutoCoachError("");
                      if (enabled) void chooseAvailableCoach(date);
                    }}
                  />
                  <span className="text-sm font-semibold">Assign coach for me</span>
                </label>
              ) : null}
              {assigningCoach ? <p role="status" className="text-sm">Checking qualified coaches' availability…</p> : null}
              {autoCoachError ? <p role="alert" className="text-sm text-maroon">{autoCoachError}</p> : null}
              {autoAssignCoach && coachId && context ? (
                <p className="text-sm" role="status">
                  Assigned for this booking: <strong>{context.coaches.find((coach) => coach.id === coachId)?.name ?? "Qualified coach"}</strong>.
                  Choose an open time below. The booking is confirmed only after payment.
                </p>
              ) : null}
              <label className="grid gap-1">
                Date · America/Chicago
                <input
                  className="box-border min-w-0 w-full max-w-full rounded-lg border p-3"
                  type="date"
                  min={chicagoDate()}
                  required
                  value={date}
                  onChange={(e) => {
                    const chosenDate = e.target.value;
                    dateChosen.current = true;
                    setDateNotice("");
                    setDate(chosenDate);
                    setTime("");
                    if (autoAssignCoach) void chooseAvailableCoach(chosenDate);
                  }}
                />
              </label>
              {dateNotice ? <p role="status" className="text-sm">{dateNotice}</p> : null}
              {loadingSlots ? (
                <p role="status">Checking available times…</p>
              ) : slotError ? (
                <p role="alert" className="text-maroon">
                  {slotError}
                </p>
              ) : slots.length ? (
                <div className="grid grid-cols-3 gap-2" aria-label="Available start times">
                  {slots.map((s) => (
                    <button
                      type="button"
                      key={s.value}
                      className={`min-h-11 rounded-lg border p-2 ${time === s.value ? "bg-ink text-white" : "bg-paper"}`}
                      aria-pressed={time === s.value}
                      onClick={() => setTime(s.value)}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="grid gap-3" role="status">
                <p>
                  {!user
                    ? "Sign in to check available times."
                    : kind === "cage"
                      ? "No cage times are available on this date. Choose another date."
                      : !athleteId ? "Select your player to check lesson times."
                      : !coachId ? "Select an instructor or choose Assign coach for me."
                      : !date ? "Choose a date to check lesson times."
                      : slotsFor(date, quote.duration).length === 0
                        ? "No start times remain on this date that fit the full lesson before closing."
                        : "This instructor has no open times for this lesson on the selected date."}
                </p>
                {nextAvailable ? <Button type="button" variant="maroon" onClick={() => {
                  dateChosen.current = true;
                  setDate(nextAvailable.date);
                  setTime("");
                  setDateNotice("Choose a start time below. All times are Central Time.");
                }}>Show next available date · {new Date(`${nextAvailable.date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric" })}</Button>
                  : user && coachId && athleteId && kind !== "cage" && date ? <p className="text-sm">No openings found in the following 28 days. Try another instructor or <Link to="/contact" className="underline">contact the office</Link>.</p> : null}
                </div>
              )}
            </fieldset>
          ) : null}
          {!recurring ? (
            <fieldset className="grid gap-3 rounded-xl border border-line p-4">
              <legend className="font-semibold">Discount code (optional)</legend>
              <label className="grid gap-1">
                Discount code
                <input
                  className="min-h-11 rounded-lg border p-3"
                  autoComplete="off"
                  autoCapitalize="characters"
                  maxLength={32}
                  value={discountText}
                  onChange={(e) => {
                    ++discountRequest.current;
                    setApplyingDiscount(false);
                    setDiscountText(e.target.value);
                    setDiscountPreview(null);
                    setDiscountError("");
                  }}
                />
              </label>
              <div className="flex flex-wrap gap-3">
                <Button
                  type="button"
                  variant="outlineDark"
                  disabled={
                    !user ||
                    !name ||
                    !email ||
                    !normalizedCode ||
                    applyingDiscount ||
                    busy ||
                    !baseQuote
                  }
                  onClick={() => void applyCode()}
                >
                  {applyingDiscount ? "Checking code…" : "Apply code"}
                </Button>
                {normalizedCode ? (
                  <Button
                    type="button"
                    variant="outlineDark"
                    disabled={busy}
                    onClick={() => {
                      ++discountRequest.current;
                      setApplyingDiscount(false);
                      setDiscountText("");
                      setDiscountPreview(null);
                      setDiscountError("");
                    }}
                  >
                    Remove code
                  </Button>
                ) : null}
              </div>
              {!user ? <p className="text-sm">Sign in to apply a code.</p> : null}
              {applied ? (
                <p role="status">
                  {applied.code} applied. You save {formatMoney(applied.quote.discount!.cents)}.
                  Total: {formatMoney(applied.quote.totalCents)}.
                </p>
              ) : normalizedCode && !applyingDiscount && !discountError ? (
                <p role="status">Apply this code to review your updated total.</p>
              ) : null}
              {discountError ? (
                <p role="alert" className="text-maroon">
                  {discountError}
                </p>
              ) : null}
            </fieldset>
          ) : null}
          {recurring ? (
            <label className="flex min-h-11 items-start gap-3">
              <input
                className="mt-1 size-5"
                type="checkbox"
                required
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              <span>
                I agree to the first-month total and the regular monthly amount shown above. My
                membership renews monthly until I cancel.{" "}
                <Link to="/family" className="underline">
                  Stop auto-renew in the family portal
                </Link>
                .
              </span>
            </label>
          ) : (
            <p className="text-sm">{CANCEL_POLICY.copy}</p>
          )}
          {context?.mode === "test" ? (
            <p role="status" className="rounded-lg bg-paper-2 p-3 font-semibold">
              Square Sandbox checkout · use test cards only. No real payment will be collected.
            </p>
          ) : null}
          <p className="text-sm">
            <Link to="/terms" className="underline">
              Booking terms
            </Link>{" "}
            ·{" "}
            <Link to="/privacy" className="underline">
              Privacy
            </Link>
          </p>
          {scopeNotice ? (
            <p role="status" className="rounded-lg bg-paper-2 p-3">
              {scopeNotice}
            </p>
          ) : context?.mode === "disabled" ? (
            <p className="rounded-lg bg-paper-2 p-3">
              Online payment is temporarily unavailable. No booking is created until payment
              succeeds. Please try again later.
            </p>
          ) : !user ? (
            <Button asChild className="w-full">
              <Link
                to="/login"
                search={{
                  next: checkoutReturnPath({
                    ...search,
                    kind,
                    date,
                    time,
                    use: household ? "household" : "team",
                    athleteCount: count,
                  }),
                }}
              >
                Sign in or create account to pay{quote ? " · " + formatMoney(quote.totalCents) : ""}
              </Link>
            </Button>
          ) : (
            <div className="grid gap-2">
              {(() => {
                const blockedHint = !hasValidContact
                  ? "Enter your parent/account name and email above to continue."
                  : needsAthlete && !athleteId
                    ? "Select an athlete above to continue."
                    : quote?.needsSlot && kind !== "cage" && !coachId
                      ? "Choose an instructor above to view available times."
                      : quote?.needsSlot && loadingSlots
                        ? "Checking available start times…"
                        : quote?.needsSlot && !slots.some((s) => s.value === time)
                          ? "Choose an available start time above to continue."
                          : normalizedCode && !applied
                            ? "Apply your discount code or remove it before continuing."
                            : recurring && !consent
                              ? "Check the monthly renewal agreement above to continue."
                              : "";
                return blockedHint ? (
                  <p role="status" className="text-sm text-muted">
                    {blockedHint}
                  </p>
                ) : null;
              })()}
              <Button
                type="submit"
                className="w-full"
                disabled={
                  !hasValidContact ||
                  (needsAthlete && !athleteId) ||
                  busy ||
                  assigningCoach ||
                  applyingDiscount ||
                  Boolean(normalizedCode && !applied) ||
                  locked ||
                  !quote ||
                  (quote.needsSlot && !slots.some((s) => s.value === time)) ||
                  (recurring && !consent)
                }
              >
                {busy
                  ? "Opening secure checkout…"
                  : `Continue to payment${quote ? " · " + formatMoney(quote.totalCents) : ""}`}
              </Button>
            </div>
          )}
        </form>
      ) : null}
    </main>
  );
}
