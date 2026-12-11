export type NavigationGroupId = "Training" | "Teams" | "Memberships";
export type NavigationLink = {
  id: string;
  label: string;
  to:
    | "/"
    | "/articles"
    | "/book"
    | "/facility"
    | "/instructors"
    | "/training"
    | "/memberships"
    | "/events"
    | "/teams"
    | "/baseball"
    | "/softball"
    | "/coaches"
    | "/tryouts"
    | "/players"
    | "/merchandise"
    | "/games"
    | "/account"
    | "/login"
    | "/contact"
    | "/about"
    | "/handbook";
  search?: { view: "plans" } | { next: "/account" };
};
export type NavigationGroup = {
  id: NavigationGroupId;
  label: string;
  children: readonly NavigationLink[];
};
export type NavigationItem = NavigationLink | NavigationGroup;

const cageMemberships: NavigationLink = {
  id: "cage-memberships",
  label: "Cage Passes",
  to: "/memberships",
};
export const navigationGroups: Record<NavigationGroupId, NavigationGroup> = {
  Training: {
    id: "Training",
    label: "Training",
    children: [
      { id: "book", label: "Book a Cage", to: "/book" },
      { id: "instructors", label: "Book a Lesson", to: "/instructors" },
      { id: "facility", label: "Facility & Rates", to: "/facility" },
      { id: "lessons", label: "Training & Lessons", to: "/training" },
      cageMemberships,
      { id: "camps", label: "Camps & Clinics", to: "/events" },
    ],
  },
  Teams: {
    id: "Teams",
    label: "Teams",
    children: [
      { id: "baseball", label: "Baseball", to: "/baseball" },
      { id: "softball", label: "Softball", to: "/softball" },
      { id: "coaches", label: "Coaches", to: "/coaches" },
      { id: "tryouts", label: "Tryouts", to: "/tryouts" },
      { id: "players", label: "Players", to: "/players" },
      { id: "handbook", label: "Parent & Player Handbook", to: "/handbook" },
      { id: "all-teams", label: "Explore all teams", to: "/teams" },
    ],
  },
  Memberships: {
    id: "Memberships",
    // Two different products live here: household cage passes and coaching plans.
    label: "Plans & Passes",
    children: [
      cageMemberships,
      {
        id: "training-memberships",
        label: "Coaching Plans",
        to: "/training",
        search: { view: "plans" },
      },
    ],
  },
};


function destinationKey(link: NavigationLink) {
  return link.search ? `${link.to}?${JSON.stringify(link.search)}` : link.to;
}

/** In the full mobile menu, omit group links that already appear as a top-level item or in a later group. */
export function mobileMenuChildren(group: NavigationGroup, navigation: NavigationItem[]) {
  const topLevel = new Set(
    navigation
      .filter((item): item is NavigationLink => !("children" in item))
      .map(destinationKey),
  );
  const groups = navigation.filter((item): item is NavigationGroup => "children" in item);
  const later = new Set(
    groups
      .slice(groups.findIndex((item) => item.id === group.id) + 1)
      .flatMap((item) => item.children.map(destinationKey)),
  );
  return group.children.filter(
    (child) => !topLevel.has(destinationKey(child)) && !later.has(destinationKey(child)),
  );
}

/** The same destinations feed desktop navigation and the mobile accordion. */
export function publicNavigation(signedIn: boolean): NavigationItem[] {
  return [
    { id: "home", label: "Home", to: "/" },
    navigationGroups.Teams,
    navigationGroups.Training,
    navigationGroups.Memberships,
    { id: "facility", label: "Facility", to: "/facility" },
    { id: "articles", label: "Articles & News", to: "/articles" },
    signedIn
      ? { id: "account", label: "Account", to: "/account" }
      : { id: "account", label: "Sign In", to: "/login", search: { next: "/account" } },
    { id: "contact", label: "Contact", to: "/contact" },
    { id: "about", label: "About", to: "/about" },
  ];
}

export function navigationActive(item: NavigationItem, path: string, search = ""): boolean {
  const plans = path === "/training" && new URLSearchParams(search).get("view") === "plans";
  if ("children" in item) {
    if (item.id === "Memberships") return path === "/memberships" || plans;
    if (item.id === "Training")
      return (
        !plans && ["/training", "/book", "/instructors", "/events"].includes(path)
      );
    return [
      "/teams",
      "/baseball",
      "/softball",
      "/coaches",
      "/tryouts",
      "/players",
      "/player",
      "/player-profiles",
      "/recruiting",
      "/handbook",
    ].some((p) => path === p || path.startsWith(p + "/"));
  }
  if (item.id === "training-memberships") return plans;
  if (item.id === "lessons") return path === "/training" && !plans;
  return path === item.to || (item.to !== "/" && path.startsWith(item.to + "/"));
}
