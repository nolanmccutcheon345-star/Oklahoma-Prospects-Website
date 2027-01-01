import { publicCoachName, publicProfileText } from "@/lib/public-profile-text"
import { publicTeamName } from "@/lib/public-labels";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { CoachBio } from "./coach-bio";
import type { PublicPerson } from "@/lib/person-contracts";
export function PeopleDirectory({
  people,
  kind,
}: {
  people: PublicPerson[];
  kind: "coaches" | "instructors";
}) {
  const [sport, setSport] = useState("all");
  const rows = people.filter((p) => (kind === "coaches" ? p.coach : p.instructor));
  const visible = rows.filter(
    (p) =>
      sport === "all" ||
      p.sports.includes(sport as "baseball" | "softball") ||
      p.teams.some((t) => t.sport === sport),
  );
  return (
    <section
      className="mx-auto max-w-5xl px-5 py-8"
      aria-label={kind === "coaches" ? "Team coaches" : "Lesson instructors"}
    >
      <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="Filter by sport">
        {["all", "baseball", "softball"].map((s) => (
          <button
            key={s}
            aria-pressed={sport === s}
            className={`min-h-11 rounded-full border px-5 capitalize ${sport === s ? "bg-navy text-white" : "bg-white"}`}
            onClick={() => setSport(s)}
          >
            {s}
          </button>
        ))}
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        {visible.map((p) => (
          <article
            id={`person-${p.id}`}
            key={p.id}
            className="flex flex-col rounded-xl border border-line bg-white p-5"
          >
            <div className="mb-4 flex h-48 items-center justify-center overflow-hidden rounded-lg bg-paper-2">
              {p.photo ? (
                <img
                  src={p.photo}
                  alt={p.name}
                  loading="lazy"
                  width={480}
                  height={320}
                  className="h-full w-full object-contain"
                />
              ) : (
                <span className="text-5xl font-semibold text-navy" aria-hidden="true">
                  {p.name
                    .replace(/^Coach\s+/i, "")
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((n) => n[0])
                    .join("")}
                </span>
              )}
            </div>
            <h2 className="text-3xl normal-case">{publicCoachName(p.name)}</h2>
            <p className="mt-2 font-semibold">
              {kind === "instructors"
                ? "Lesson Instructor"
                : [...new Set([...p.teams.map((t) => t.role), ...(p.title ? [p.title] : [])])].join(
                    " · ",
                  ) || "Coach"}
            </p>
            <p className="mt-1 capitalize text-muted">
              {[...new Set([...p.sports, ...p.teams.map((t) => t.sport)])].join(" · ")}
            </p>
            {kind === "instructors" && (
              <>
                <p className="mt-3">
                  {p.specialties.join(" · ") || "Contact the office to discuss coaching focus."}
                </p>
                {p.ages && <p className="mt-1 text-sm">Ages & experience: {p.ages}</p>}
              </>
            )}
            {p.teams.length > 0 && (
              <div className="mt-4">
                <h3 className="text-xl">Coaching assignments</h3>
                {p.teams.map((t) => (
                  <div key={t.id} className="mt-2">
                    <Link
                      to="/teams/$teamId"
                      params={{ teamId: t.id }}
                      className="inline-flex min-h-6 items-center font-semibold underline"
                    >
                      {publicTeamName(t.name)}
                    </Link>
                    <p className="text-sm">{t.role}</p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {t.seasons.map((s) => (
                        <span className="rounded bg-paper-2 px-2 py-1 text-xs" key={s}>
                          {s}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="mt-4">
              <CoachBio>
                {[p.bio, p.approach, p.ages, p.achievements, p.welcome]
                  .map(publicProfileText)
                  .filter(Boolean)
                  .join("\n\n")}
              </CoachBio>
            </div>
            {p.bookable && (
              <a
                href={`/training?instructor=${encodeURIComponent(p.coachId)}`}
                className="mt-auto flex min-h-12 items-center justify-center rounded-lg bg-maroon px-4 py-3 font-semibold text-white"
              >
                {kind === "instructors"
                  ? `Book with Coach ${publicCoachName(p.name).replace(/^Coach\s+/i, "")}`
                  : "View Lessons & Availability"}
              </a>
            )}
            {kind === "instructors" && !p.bookable && (
              <p className="mt-4 text-sm text-muted">
                Online lesson availability has not been published.{" "}
                <Link to="/contact" className="underline">
                  Contact the office
                </Link>{" "}
                for options.
              </p>
            )}
          </article>
        ))}
      </div>
      {!visible.length && (
        <p className="rounded-xl border p-5">
          No published {kind} match this view.{" "}
          <Link to="/contact" className="underline">
            Contact the office
          </Link>{" "}
          for help.
        </p>
      )}
    </section>
  );
}

/** A short path into the published instructor directory and coach-specific booking. */
export function InstructorChoices({ people }: { people: PublicPerson[] | null }) {
  const instructors = people?.filter((person) => person.instructor && person.bookable) ?? [];
  // Keep the directory order while placing Rachael in the second spot on phones and desktops.
  const rachaelIndex = instructors.findIndex(
    (person) => person.coachId === "c-d5ae129775a2e0118a85541172a72fd5",
  );
  if (rachaelIndex > 1) {
    instructors.splice(1, 0, ...instructors.splice(rachaelIndex, 1));
  }
  if (!instructors.length) return null;
  return (
    <section aria-labelledby="instructor-choices" className="mx-auto max-w-6xl px-5 py-8">
      <h2 id="instructor-choices" className="text-3xl">Choose an instructor</h2>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {instructors.map((person) => {
          const name = publicCoachName(person.name);
          const initials = name.replace(/^Coach\s+/i, "").split(/\s+/).slice(0, 2).map((part) => part[0]).join("");
          return (
            <li key={person.id}>
              <Link
                to="/training"
                search={{ instructor: person.coachId }}
                className="flex min-h-20 items-center gap-3 rounded-xl border border-line bg-paper p-3 hover:underline"
              >
                {person.photo ? (
                  <img src={person.photo} alt="" width={56} height={56} loading="lazy" className="size-14 shrink-0 rounded-full object-cover" />
                ) : (
                  <span aria-hidden="true" className="grid size-14 shrink-0 place-items-center rounded-full bg-paper-2 font-semibold">{initials}</span>
                )}
                <span>
                  <span className="block font-semibold">{name}</span>
                  <span className="block text-sm text-muted">{person.specialties.join(" · ")}</span>
                  <span className="block text-sm">View lesson times</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      <Link to="/instructors" className="mt-3 inline-flex min-h-11 items-center font-semibold underline">See all instructors</Link>
    </section>
  );
}
