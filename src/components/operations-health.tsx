import { useState } from "react";
import { getOperationsHealth } from "@/lib/front-office-api";
import { Button } from "./ui/button";
import { heardAboutLabel } from "@/lib/acquisition";
import { utilizationPercent, WEEKDAY_NAMES, type UtilizationWindow } from "@/lib/utilization";

function pct(booked: number, open: number) {
  const value = utilizationPercent(booked, open);
  return value === null ? "—" : `${value}%`;
}
function hourLabel(hour: number) {
  const h = hour % 12 || 12;
  return `${h} ${hour < 12 ? "AM" : "PM"}`;
}

export function UtilizationReport({ window: w }: { window: UtilizationWindow }) {
  const hours = [...new Set(w.slots.map((s) => s.hour))].sort((a, b) => a - b);
  const cell = (dow: number, hour: number) => w.slots.find((s) => s.dow === dow && s.hour === hour);
  return (
    <div className="space-y-3">
      <p>
        {w.bookedHours} of {w.openHours} open lane-hours booked ({pct(w.bookedHours, w.openHours)}) ·{" "}
        {w.from} to {w.to} · {w.resources} rentable spaces
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[20rem] text-sm">
          <caption className="text-left font-semibold">By weekday</caption>
          <thead>
            <tr>
              <th scope="col" className="text-left">Day</th>
              <th scope="col" className="text-right">Booked hrs</th>
              <th scope="col" className="text-right">Open hrs</th>
              <th scope="col" className="text-right">Used</th>
            </tr>
          </thead>
          <tbody>
            {w.byWeekday.map((d) => (
              <tr key={d.dow}>
                <th scope="row" className="text-left font-normal">{WEEKDAY_NAMES[d.dow]}</th>
                <td className="text-right">{d.bookedHours}</td>
                <td className="text-right">{d.openHours}</td>
                <td className="text-right">{pct(d.bookedHours, d.openHours)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[36rem] text-xs">
          <caption className="text-left text-sm font-semibold">
            Share of open lane time booked, by hour (Central)
          </caption>
          <thead>
            <tr>
              <th scope="col" className="text-left">Hour</th>
              {WEEKDAY_NAMES.map((name) => (
                <th key={name} scope="col" className="text-right">{name.slice(0, 3)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {hours.map((hour) => (
              <tr key={hour}>
                <th scope="row" className="text-left font-normal">{hourLabel(hour)}</th>
                {WEEKDAY_NAMES.map((name, dow) => {
                  const slot = cell(dow, hour);
                  return (
                    <td key={name} className="text-right">
                      {slot ? pct(slot.bookedHours, slot.openHours) : "closed"}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {w.outsideHoursBooked > 0 && (
        <p className="text-sm">{w.outsideHoursBooked} booked lane-hours fell outside posted hours and are not in the percentages.</p>
      )}
    </div>
  );
}
export function OperationsHealth() {
  const [data, setData] = useState<Awaited<ReturnType<typeof getOperationsHealth>>>();
  const [range, setRange] = useState<"last30" | "last90">("last30");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function refresh() {
    setBusy(true);
    setError("");
    try {
      setData(await getOperationsHealth());
    } catch {
      setError("Could not load the operational summary. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      aria-labelledby="operations-health-title"
      className="rounded-xl border border-line bg-white p-5"
    >
      <h2 id="operations-health-title" className="text-2xl">
        Publication & business health
      </h2>
      <p className="mt-2 text-sm text-muted">
        Owner-only counts from saved records. No athlete identities and no third-party visitor tracking.
      </p>
      <Button className="mt-3" disabled={busy} onClick={() => void refresh()}>
        {busy ? "Loading summary…" : data ? "Refresh summary" : "View operational summary"}
      </Button>
      {error && (
        <p role="alert" className="mt-3">
          {error}
        </p>
      )}
      {data && (
        <div className="mt-4 space-y-4" aria-live="polite">
          <p className="text-sm">
            Checked{" "}
            {new Date(data.checkedAt).toLocaleString("en-US", { timeZone: "America/Chicago" })}{" "}
            Central.
          </p>
          <div>
            <h3 className="font-semibold">Public roster consent</h3>
            <p>
              {data.roster.published} published · {data.roster.withheld} withheld ·{" "}
              {data.roster.revoked} revoked · {data.roster.withdrawn} withdrawn
            </p>
            <p className="text-sm text-muted">
              Counts are roster entries on open teams, not unique athletes. Revoked entries are
              included in withheld.
            </p>
          </div>
          <div>
            <h3 className="font-semibold">Records created in the last 30 days</h3>
            <p>
              {data.outcomes.tryouts} tryout requests · {data.outcomes.paidOrders} currently paid
              production orders · {data.outcomes.bookings} confirmed or completed production order
              bookings
            </p>
            <p className="text-sm text-muted">
              Current saved statuses; refunded orders and cancelled bookings are excluded.
              Credit-only bookings without a production order are excluded. These counts are not a
              conversion rate or a provider reconciliation.
            </p>
          </div>
          <div>
            <h3 className="font-semibold">Lane utilization</h3>
            <div role="group" aria-label="Utilization window" className="mt-2 flex gap-2">
              {(["last30", "last90"] as const).map((key) => (
                <Button
                  key={key}
                  type="button"
                  variant={range === key ? "primary" : "outlineDark"}
                  aria-pressed={range === key}
                  onClick={() => setRange(key)}
                >
                  Last {key === "last30" ? 30 : 90} days
                </Button>
              ))}
            </div>
            <div className="mt-3">
              <UtilizationReport window={data.utilization[range]} />
            </div>
            <p className="mt-2 text-sm text-muted">
              Booked hours are confirmed or completed bookings on each rentable space (lanes 3–4
              count as one fielding area), including lessons, team practices and credit bookings.
              Sandbox payments and staff facility blocks are excluded. Open hours are posted
              facility hours × spaces for complete days ending yesterday.
            </p>
          </div>
          <div>
            <h3 className="font-semibold">New account sources</h3>
            {(["last30", "last90"] as const).map((key) => {
              const a = data.acquisition[key];
              return (
                <div key={key} className="mt-2">
                  <p>
                    Last {a.days} days: {a.accounts} new accounts · {a.withSource} with a source
                    recorded
                  </p>
                  {a.heardAbout.length > 0 && (
                    <p className="text-sm">
                      Heard about us:{" "}
                      {a.heardAbout.map((h) => `${heardAboutLabel(h.value)} ${h.count}`).join(" · ")}
                    </p>
                  )}
                  {a.utmSources.length > 0 && (
                    <p className="text-sm">
                      Campaign sources: {a.utmSources.map((u) => `${u.value} ${u.count}`).join(" · ")}
                    </p>
                  )}
                </div>
              );
            })}
            <p className="mt-2 text-sm text-muted">
              From the optional sign-up question and first-visit campaign tags (utm_source) saved
              in the visitor's own browser. Counts only; accounts without an answer are not
              guessed.
            </p>
          </div>
          <div>
            <h3 className="font-semibold">Payment follow-up</h3>
            <p>
              {data.queues.paymentReview} orders under review · {data.queues.pendingEvents} pending
              Square events · {data.queues.pendingRefunds} pending refunds
            </p>
            <p className="text-sm text-muted">
              Pending work may be normal. Review details in Payments; this summary makes no payment
              changes.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
