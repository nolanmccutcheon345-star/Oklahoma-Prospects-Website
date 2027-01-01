import { InstructorChoices } from "@/components/people-directory";
import { getPublicPeople } from "@/lib/person-api";
import type { PublicPerson } from "@/lib/person-contracts";
import { publicRequest } from "@/lib/public-request";
import { getHomepageJournal } from "@/lib/journal/api";
import { JournalStrip } from "@/components/journal/public";
import { getPublicCatalogSnapshot } from "@/lib/ops";
import { getPublicHomepage } from "@/lib/website-content-api";
import { FacilityStrip, HomepagePeople } from "@/components/homepage-content";
import { RentalCards } from "@/components/pricing-cards";
import { ACTIVE_SEASON } from "@/lib/active-season";
import { formatDollars } from "@/lib/pricing";
import { CatalogProvider, useLiveCatalog } from "@/lib/use-catalog";
import { pageHead } from "@/lib/seo";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, MapPin } from "lucide-react";
import { BrandImage } from "@/components/brand-image";
import { FaqList } from "@/components/faq-list";
import { GoogleReview } from "@/components/google-review";
import { HoursChip } from "@/components/hours-chip";
import { MembershipPlans } from "@/components/membership-plans";

import { Button } from "@/components/ui/button";
import { ThanksgivingCampPromo } from "@/components/thanksgiving-camp-promo";
import { CANCEL_POLICY, CLUB, LINKS, PROOF } from "@/lib/club";
import { useCurrentUserState } from "@/lib/auth/use-current-user";

export const Route = createFileRoute("/")({
  head: () =>
    pageHead(
      "/",
      "Baseball & Softball Training, Lessons & Teams",
      "Book indoor baseball and softball cages, coaching, and teams in Broken Arrow. Serving northeast Oklahoma since 2008.",
      false,
    ),
  loader: async () => {
    const [catalog, homepage, journal, people] = await Promise.all([
      getPublicCatalogSnapshot(),
      getPublicHomepage(),
      getHomepageJournal(),
      publicRequest(getPublicPeople()).catch(() => null),
    ]);
    return { catalog, homepage, journal, people };
  },
  component: HomeRoute,
});

function HomeRoute() {
  const data = Route.useLoaderData();
  return (
    <CatalogProvider initial={data.catalog}>
      <Home homepage={data.homepage} journal={data.journal} people={data.people} />
    </CatalogProvider>
  );
}

function Home({ homepage, journal, people }: { homepage: Awaited<ReturnType<typeof getPublicHomepage>>; journal: Awaited<ReturnType<typeof getHomepageJournal>>; people: PublicPerson[] | null }) {
  const catalog = useLiveCatalog();
  return (
    <main id="main">
      <section className="relative isolate overflow-hidden bg-ink text-fg-inverse">
        <div className="absolute inset-0 -z-10 bg-gradient-to-br from-ink to-maroon/25" />
        <div className="mx-auto grid max-w-6xl items-center gap-6 px-5 pt-5 pb-10 md:grid-cols-2 md:gap-8 md:py-12">
          <img
            src="/brand/home-baseball-softball.svg"
            alt=""
            width={960}
            height={480}
            fetchPriority="high"
            className="block h-auto w-full rounded-xl border border-fg-inverse/15 md:col-start-2 md:row-start-1"
          />
          <div className="md:col-start-1 md:row-start-1">
            <HoursChip />
            <p className="mt-5 text-xs font-semibold tracking-[0.16em] text-powder uppercase">
              Broken Arrow · Indoor baseball & softball
            </p>
            <h1 className="mt-3 max-w-xl font-display text-5xl leading-[0.9] font-extrabold italic sm:text-6xl">
              <span className="block">BASEBALL & SOFTBALL.</span>
              <span className="block">BUILT FOR THE WORK.</span>
            </h1>
            <p className="mt-5 max-w-md text-[1.05rem] leading-relaxed text-fg-soft">
              Indoor baseball and softball training in Broken Arrow. Rent a batting cage, book private
              instruction, or explore Prospects teams and tryouts.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Button asChild>
                <Link to="/book">Book a Cage</Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/instructors">Book a Lesson</Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/tryouts">Tryouts</Link>
              </Button>
            </div>
            <p className="mt-4 text-sm text-fg-soft">
              <a href={LINKS.maps} className="underline">
                {CLUB.venueName} · {CLUB.addressLine1}, {CLUB.addressLine2}
              </a>
            </p>
          </div>
        </div>
        <div className="absolute inset-x-0 bottom-0 h-1 bg-gradient-to-r from-maroon from-70% to-powder" />
      </section>

      <ThanksgivingCampPromo />
      <InstructorChoices people={people} />

      <section className="bg-ink">
        <div className="mx-auto grid max-w-3xl grid-cols-4 gap-px border-t border-fg-inverse/10">
          {PROOF.map((item) => (
            <div key={item.label} className="px-2 py-4 text-center">
              <p className="text-[0.65rem] font-semibold tracking-widest text-fg-soft uppercase">
                {item.label}
              </p>
              <p className="mt-1 font-display text-sm font-extrabold text-powder uppercase sm:text-base">
                {item.value}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-3xl px-5 py-8">
        <p className="text-xs font-semibold tracking-[0.16em] text-maroon uppercase">Start here</p>
        <h2 className="mt-2 text-3xl">What would you like to do?</h2>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <PathCard
            to="/book"
            kicker={
              catalog.cages.find((r) => r.id === "individual")
                ? `From ${formatDollars(catalog.cages.find((r) => r.id === "individual")!.price)} / hour`
                : "Cage rentals"
            }
            title="Book a cage"
            body="Reserve indoor cage time for individual training or team practice."
          />
          <PathCard
            to="/training"
            kicker="Baseball & softball instruction"
            title="Book coaching"
            body="Find private lessons, packages, and monthly development plans. No assessment required."
          />
          <MemberPathCard />
          <PathCard
            to="/tryouts"
            kicker={`${ACTIVE_SEASON} teams`}
            title="Find a team or tryout"
            body="Meet our teams and request a scheduled tryout or individual evaluation."
          />
        </div>
      </section>

      <section
        aria-label="Coaching and teams"
        className="mx-auto grid max-w-3xl items-center gap-6 px-5 pt-2 pb-10 md:grid-cols-2"
      >
        <div className="grid aspect-[4/3] grid-cols-2 overflow-hidden rounded-2xl">
          <BrandImage
            src="/brand/training.jpg"
            alt="Coach working with athletes at Prospects Sports Academy"
            className="size-full min-w-0 object-cover"
          />
          <img
            src="/brand/home-softball-practice.svg"
            alt="Illustration of a yellow softball on a batting tee"
            width={480}
            height={640}
            loading="lazy"
            className="size-full min-w-0 object-cover"
          />
        </div>
        <div>
          <p className="text-xs font-semibold tracking-[0.16em] text-maroon uppercase">
            Coaching and teams
          </p>
          <h2 className="mt-2 text-3xl">Coaching built around your athlete.</h2>
          <p className="mt-3 text-muted">
            Work with experienced coaches, build your skills through lessons, and explore baseball
            and softball teams at Prospects Sports Academy.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button asChild variant="maroon">
              <Link to="/training">Explore Lessons</Link>
            </Button>
            <Button asChild variant="outlineDark">
              <Link to="/coaches">Meet Our Coaches</Link>
            </Button>
            <Button asChild variant="outlineDark">
              <Link to="/teams">Explore Teams</Link>
            </Button>
          </div>
        </div>
      </section>

      <section className="bg-paper-2 py-10">
        <div className="mx-auto max-w-6xl px-5">
          <div className="flex flex-col items-stretch gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-3xl">Cage rates</h2>
              <p className="mt-1 text-muted">
                Choose your space, reserve your time, and pay online. Rates below are per hour.
              </p>
              <p className="mt-2 text-sm text-muted">
                Payment confirms your booking. {CANCEL_POLICY.short}.
              </p>
            </div>
            <Button
              asChild
              variant="outlineDark"
              size="sm"
              className="min-h-11 w-full shrink-0 whitespace-nowrap sm:w-auto"
            >
              <Link to="/book">Book a cage</Link>
            </Button>
          </div>
          <div className="mt-6">
            <RentalCards />
          </div>
          <p className="mt-4 text-sm text-muted">
            Softball trains here too — Lane 7 is dual-use. Compare monthly cage passes below using
            current rates and included hours.
          </p>
        </div>
      </section>

      <section className="bg-paper py-12">
        <div className="mx-auto max-w-6xl px-5">
          <p className="text-xs font-semibold tracking-[0.16em] text-maroon uppercase">
            Cage memberships
          </p>
          <h2 className="mt-2 text-3xl">Compare monthly cage access.</h2>
          <p className="mt-3 max-w-xl text-muted">
            Make practice part of your routine. Choose a monthly cage pass for household training,
            or explore lesson memberships for coached development.
          </p>
          <div className="mt-6">
            <MembershipPlans cta="Compare memberships" />
          </div>
        </div>
      </section>

      <FacilityStrip />
      <HomepagePeople initial={homepage} />

      <section className="mx-auto max-w-3xl px-5 py-10">
        <h2 className="text-3xl">Straight answers</h2>
        <FaqList />
      </section>

      <section className="bg-paper-2 py-10">
        <div className="mx-auto max-w-3xl px-5">
          <h2 className="text-3xl">We’re here to help.</h2>
          <p className="mt-2 mb-5 text-muted">
            Contact Prospects Sports Academy for help with bookings, lessons, memberships, and
            teams.
          </p>
          <Link to="/contact" className="inline-flex min-h-11 items-center uppercase underline">
            Contact Prospects Sports Academy
          </Link>
          <a
            href={LINKS.maps}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 flex min-h-20 items-center gap-3 rounded-xl bg-paper px-4 py-3 no-underline shadow-border"
          >
            <MapPin className="size-5 text-maroon" aria-hidden />
            <span>
              <span className="block text-[0.7rem] font-semibold tracking-widest text-muted uppercase">
                {CLUB.venueName}
              </span>
              <span className="block text-sm font-semibold">{CLUB.addressLine1}</span>
              <span className="block text-sm">{CLUB.addressLine2}</span>
              <span className="sr-only"> (opens in a new tab)</span>
            </span>
          </a>
          <div className="mt-6">
            <GoogleReview />
          </div>
        </div>
      </section>
      <JournalStrip articles={journal.feed?.articles || []} />
    </main>
  );
}

function MemberPathCard() {
  const { user, isPending } = useCurrentUserState();
  if (isPending || !user) {
    return (
      <PathCard
        to="/login"
        kicker="Parents · players · coaches"
        title="Go to my account"
        body="Manage your bookings, memberships, athlete profiles, and team information."
      />
    );
  }
  return (
    <PathCard
      to="/account"
      kicker="Already signed in"
      title="Go to my account"
      body="Manage your bookings, memberships, athlete profiles, and team information."
    />
  );
}

function PathCard({
  to,
  kicker,
  title,
  body,
}: {
  to: "/book" | "/training" | "/more" | "/tryouts" | "/account" | "/login";
  kicker: string;
  title: string;
  body: string;
}) {
  return (
    <Link
      to={to}
      className="flex items-center justify-between gap-4 rounded-2xl bg-paper-2 p-5 no-underline shadow-border"
    >
      <span>
        <span className="block text-xs font-semibold tracking-[0.16em] text-maroon uppercase">
          {kicker}
        </span>
        <span className="mt-1 block font-display text-2xl uppercase">{title}</span>
        <span className="mt-1 block text-sm text-muted">{body}</span>
      </span>
      <ArrowRight className="size-5 shrink-0 text-maroon" aria-hidden />
    </Link>
  );
}
