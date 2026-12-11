import { Link } from "@tanstack/react-router";

/**
 * Two-card chooser that separates household cage passes (self-guided cage time)
 * from coaching plans (coached sessions). Copy and links only; no checkout logic.
 */
export function PlanChooser({ current }: { current?: "cage-passes" | "coaching-plans" }) {
  const cards = [
    {
      id: "cage-passes" as const,
      eyebrow: "Practice on your own",
      title: "Cage passes",
      copy: "Monthly cage hours for your household's own practice. No coach included.",
      cta: "Compare cage passes",
    },
    {
      id: "coaching-plans" as const,
      eyebrow: "Train with a coach",
      title: "Coaching plans",
      copy: "Monthly coached sessions with a written plan and progress tracking.",
      cta: "Compare coaching plans",
    },
  ];
  return (
    <nav aria-label="Choose a monthly option" className="grid gap-4 sm:grid-cols-2">
      {cards.map((card) => {
        const here = card.id === current;
        return (
          <section
            key={card.id}
            aria-labelledby={`plan-chooser-${card.id}`}
            className={`flex flex-col rounded-2xl p-5 ${here ? "bg-navy text-fg-inverse" : "bg-paper-2 text-ink shadow-border"}`}
          >
            <p
              className={`text-xs font-semibold tracking-[0.14em] uppercase ${here ? "text-powder" : "text-maroon"}`}
            >
              {card.eyebrow}
            </p>
            <h2 id={`plan-chooser-${card.id}`} className="mt-1 font-display text-2xl uppercase">
              {card.title}
            </h2>
            <p className={`mt-2 text-sm ${here ? "text-fg-soft" : "text-muted"}`}>{card.copy}</p>
            {here ? (
              <p className="mt-4 text-sm font-semibold" aria-current="page">
                You are viewing {card.title.toLowerCase()}
              </p>
            ) : card.id === "cage-passes" ? (
              <Link
                to="/memberships"
                className="mt-4 inline-flex min-h-11 items-center font-semibold underline"
              >
                {card.cta}
              </Link>
            ) : (
              <Link
                to="/training"
                search={{ view: "plans" }}
                hash="memberships"
                className="mt-4 inline-flex min-h-11 items-center font-semibold underline"
              >
                {card.cta}
              </Link>
            )}
          </section>
        );
      })}
    </nav>
  );
}
