import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { HoursChip } from "@/components/hours-chip";
import { PageHero } from "@/components/page-hero";
import { PlanChooser } from "@/components/plan-chooser";
import { RentalCards } from "@/components/pricing-cards";
import { TeamRentalBlock } from "@/components/team-rental-block";
import { Button } from "@/components/ui/button";
import { CLUB, LINKS, SERVICE_AREA } from "@/lib/club";
import { getPublicCatalogSnapshot } from "@/lib/ops";
import { pageHead } from "@/lib/seo";
import { CatalogProvider } from "@/lib/use-catalog";

const AREA_LIST = `${SERVICE_AREA.slice(0, -1).join(", ")} and ${SERVICE_AREA.at(-1)}`;

export const Route = createFileRoute("/serving-tulsa-area")({
  head: () =>
    pageHead(
      "/serving-tulsa-area",
      "Serving the Tulsa Area: Batting Cages & Lessons",
      `Indoor baseball and softball cages, private lessons and teams in Broken Arrow for families from ${AREA_LIST}.`,
      false,
    ),
  loader: () => getPublicCatalogSnapshot(),
  component: ServingTulsaAreaRoute,
});

function ServingTulsaAreaRoute() {
  const initial = Route.useLoaderData();
  return (
    <CatalogProvider initial={initial}>
      <ServingTulsaAreaPage />
    </CatalogProvider>
  );
}

const offerings = [
  {
    title: "Batting cage rentals",
    copy: "Book indoor cage time online for hitting or pitching work, from 30 minutes to 3 hours.",
    to: "/book" as const,
    cta: "Book a cage",
  },
  {
    title: "Private lessons",
    copy: "Pitching, hitting, catching and fielding instruction. Your first lesson doubles as your assessment, at the normal lesson price.",
    to: "/training" as const,
    cta: "Find a lesson",
  },
  {
    title: "Baseball teams",
    copy: "Competitive baseball teams and tryouts based at our Broken Arrow facility.",
    to: "/baseball" as const,
    cta: "Explore baseball",
  },
  {
    title: "Softball teams",
    copy: "Fastpitch softball teams and training, with their own coaches and schedule.",
    to: "/softball" as const,
    cta: "Explore softball",
  },
];

function ServingTulsaAreaPage() {
  return (
    <main id="main">
      <PageHero
        eyebrow="Serving the Tulsa area"
        title="Indoor baseball & softball"
        accent="for Tulsa-area families."
        copy={`${CLUB.name} trains players at the ${CLUB.venueName} in Broken Arrow. We welcome players, families and teams from ${AREA_LIST}.`}
        image="/brand/facility.jpg"
        actions={
          <>
            <Button asChild>
              <Link to="/book">Book a cage</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/training">Private lessons</Link>
            </Button>
          </>
        }
      />

      <section className="mx-auto grid max-w-6xl gap-6 px-5 py-10 md:grid-cols-[1.2fr_0.8fr]">
        <div>
          <h2 className="text-3xl">One facility, built for reps</h2>
          <p className="mt-3 text-muted">
            Seven indoor lanes for hitting, pitching and fielding work, open year-round by booking.
            Families across the Tulsa area use the {CLUB.venueName} for individual practice,
            coached lessons and team workouts.
          </p>
          <h3 className="mt-6 text-xl font-semibold">Communities we serve</h3>
          <ul className="mt-2 flex flex-wrap gap-2" aria-label="Communities we serve">
            {SERVICE_AREA.map((city) => (
              <li key={city} className="rounded-full bg-paper-2 px-3 py-1 text-sm font-semibold shadow-border">
                {city}, OK
              </li>
            ))}
          </ul>
        </div>
        <aside className="rounded-2xl bg-ink p-5 text-fg-inverse">
          <h2 className="text-2xl">Visit {CLUB.venueName}</h2>
          <HoursChip className="mt-4" />
          <p className="mt-4 text-fg-soft">
            {CLUB.addressLine1}
            <br />
            {CLUB.addressLine2}
          </p>
          <p className="mt-3 text-sm text-fg-soft">
            {CLUB.hoursWeekday}
            <br />
            {CLUB.hoursWeekend}
          </p>
          <p className="mt-3 text-sm">
            <a className="inline-flex min-h-11 items-center underline" href={`tel:${CLUB.phoneTel}`}>
              Call / text {CLUB.phoneDisplay}
            </a>
          </p>
          <Button asChild className="mt-3">
            <a href={LINKS.maps} target="_blank" rel="noopener noreferrer">
              Get directions
              <ArrowUpRight className="size-4" />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </Button>
        </aside>
      </section>

      <section className="bg-paper-2 py-10">
        <div className="mx-auto max-w-6xl px-5">
          <h2 className="text-3xl">What families come here for</h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {offerings.map((item) => (
              <article key={item.title} className="flex flex-col rounded-2xl bg-white p-5 shadow-border">
                <h3 className="font-display text-xl uppercase">{item.title}</h3>
                <p className="mt-2 text-sm text-muted">{item.copy}</p>
                <Link
                  to={item.to}
                  className="mt-auto inline-flex min-h-11 items-center pt-3 font-semibold underline"
                >
                  {item.cta}
                </Link>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-10">
        <h2 className="text-3xl">Current cage rates</h2>
        <p className="mt-2 text-muted">Published rental rates. Book online and pay at checkout.</p>
        <div className="mt-6">
          <RentalCards />
        </div>
      </section>

      <section className="bg-paper py-10">
        <div className="mx-auto max-w-6xl px-5">
          <h2 className="mb-6 text-3xl">Training every month?</h2>
          <PlanChooser />
        </div>
      </section>

      <section className="mx-auto max-w-3xl px-5 py-10">
        <TeamRentalBlock />
      </section>
    </main>
  );
}
