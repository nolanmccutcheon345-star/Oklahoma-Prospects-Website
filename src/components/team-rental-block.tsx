import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { formatDollars } from "@/lib/pricing";
import { useLiveCatalog } from "@/lib/use-catalog";

/** Contact-form subject that pre-fills "I'm interested in a team cage rental." */
export const TEAM_RENTAL_SUBJECT = "a team cage rental";

/**
 * Team-rental call to action for coaches and organizations. The rate is read from
 * the live published catalog (the "team" cage service), never hard-coded, so it
 * follows owner repricing automatically. Inquiries use the existing contact form.
 */
export function TeamRentalBlock({ tone = "paper" }: { tone?: "paper" | "ink" }) {
  const catalog = useLiveCatalog();
  const team =
    catalog.status === "ready" ? catalog.cages.find((rental) => rental.id === "team") : undefined;
  const dark = tone === "ink";
  return (
    <section
      aria-labelledby="team-rental-heading"
      className={`rounded-2xl p-6 ${dark ? "bg-ink text-fg-inverse" : "bg-paper-2 text-ink shadow-border"}`}
    >
      <p
        className={`text-xs font-semibold tracking-[0.14em] uppercase ${dark ? "text-powder" : "text-maroon"}`}
      >
        Coaches & organizations
      </p>
      <h2 id="team-rental-heading" className="mt-1 text-3xl">
        Team cage rentals
      </h2>
      <p className={`mt-2 ${dark ? "text-fg-soft" : "text-muted"}`}>
        Dedicated cage time for baseball and softball team practices.
        {team ? (
          <>
            {" "}
            Current team cage rate:{" "}
            <strong className={dark ? "text-fg-inverse" : "text-ink"}>
              {formatDollars(team.price)} {team.unit}
            </strong>
            .
          </>
        ) : (
          " Ask the front desk for the current team cage rate."
        )}
      </p>
      <h3 className="mt-4 text-lg font-semibold">How to set up team time</h3>
      <ol className={`mt-2 grid list-decimal gap-1 pl-5 text-sm ${dark ? "text-fg-soft" : "text-muted"}`}>
        <li>Send a team rental request with your team name, sport and age group.</li>
        <li>Include the days, times and number of weeks you want.</li>
        <li>The front desk confirms availability and schedules your practices.</li>
      </ol>
      <div className="mt-5 flex flex-wrap gap-3">
        <Button asChild variant={dark ? "primary" : "maroon"}>
          <Link to="/contact" search={{ subject: TEAM_RENTAL_SUBJECT }} hash="contact-form">
            Request team cage time
          </Link>
        </Button>
        <Button asChild variant={dark ? "outline" : "outlineDark"}>
          <Link to="/book" search={{ space: "team" }}>
            See team cage availability
          </Link>
        </Button>
      </div>
    </section>
  );
}
