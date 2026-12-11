import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { getPlanNudge } from "@/lib/plan-nudge-api";
import { planSuggestion, type PlanNudgeSignal } from "@/lib/plan-nudge";
import { useLiveCatalog } from "@/lib/use-catalog";

/**
 * After a family's first paid lesson or second cage booking, show the published plan
 * or pass that would have covered it. Prices come from the live catalog; this never
 * changes a booking, quote, credit or charge, and renders nothing when no option saves.
 */
export function PlanNudge({ orderId }: { orderId: string }) {
  const [signal, setSignal] = useState<PlanNudgeSignal | null>(null);
  const catalog = useLiveCatalog();
  useEffect(() => {
    let active = true;
    getPlanNudge({ data: { orderId } })
      .then((result) => {
        if (active) setSignal(result);
      })
      .catch(() => {
        /* optional suggestion; stay silent on failure */
      });
    return () => {
      active = false;
    };
  }, [orderId]);
  if (!signal || catalog.status !== "ready") return null;
  const suggestion = planSuggestion(catalog, signal);
  if (!suggestion) return null;
  return (
    <aside
      aria-labelledby="plan-nudge-heading"
      className="my-6 rounded-2xl bg-paper-2 p-5 shadow-border"
    >
      <p className="text-xs font-semibold tracking-[0.14em] text-maroon uppercase">
        {suggestion.kind === "cage-plan" ? "Cage passes" : "Coaching plans"}
      </p>
      <h2 id="plan-nudge-heading" className="mt-1 text-2xl">
        {suggestion.headline}
      </h2>
      <p className="mt-2">{suggestion.detail}</p>
      <p className="mt-2 text-sm text-muted">{suggestion.note}</p>
      <Button asChild className="mt-4">
        {suggestion.kind === "cage-plan" ? (
          <Link to="/memberships">Compare cage passes</Link>
        ) : (
          <Link to="/training" search={{ view: "plans" }} hash="memberships">
            Compare coaching plans
          </Link>
        )}
      </Button>
    </aside>
  );
}
