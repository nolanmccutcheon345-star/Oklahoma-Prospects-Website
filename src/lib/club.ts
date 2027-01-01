import { dollars, formatMoney, PRICES } from "./pricing";
import { processingInclusiveCents } from "./processing-prices.js";
export const CLUB = {
  name: "Prospects Sports Academy",
  venueName: "Prospects Sports Facility",
  googleListingName: "Prospects Sports Academy",
  shortName: "Prospects",
  tagline: "Indoor baseball & softball in Broken Arrow.",
  established: 2008,
  mindset: ["Grit", "Heart", "Pride"],
  phoneDisplay: "(918) 922-8114",
  phoneTel: "+19189228114",
  email: "stevemccutcheon89@gmail.com",
  addressLine1: "3804 S. Elm Pl., Suite A",
  addressLine2: "Broken Arrow, OK 74011",
  city: "Broken Arrow, Oklahoma",
  sports: "Baseball & softball",
  hoursWeekday: "Mon–Fri · 10 AM–9 PM by booking",
  hoursWeekend: "Sat 10 AM–8 PM · Sun 12–8 PM by booking",
  cancellation:
    "Cancel 48 hours ahead for a full refund. Between 24 and 48 hours: 50% refund. Inside 24 hours: no refund.",
  coachSteve: "Coach Steve",
  coachStevePhone: "(918) 760-2719",
  coachSteveTel: "+19187602719",
} as const;

/**
 * Google Business Profile identifiers for 3804 S Elm Pl Ste A, Broken Arrow, OK 74011.
 * Verified 2026-12-11 from Google Maps' own place data (listing currently titled
 * "Oklahoma prospects baseball", owner-claimed). Change only here.
 */
export const GOOGLE_PLACE_ID = "ChIJDeQhmweJtocRUW02pJymjAw";
export const GOOGLE_CID = "904280816894766417";
/** Address point from the U.S. Census and OpenStreetMap geocoders (agree to 4 decimals). */
export const FACILITY_GEO = { latitude: 36.0153, longitude: -95.7975 } as const;
/** Communities the facility serves (no drive-time claims). */
export const SERVICE_AREA = ["Broken Arrow", "Tulsa", "Bixby", "Owasso", "Jenks"] as const;

export const LINKS = {
  book: "/book",
  bookSchedule: "/book",
  tryouts: "/tryouts",
  memberships: "/memberships",
  development: "/training",
  memberApp: "/account",
  pricing: "/training",
  coaches: "/coaches",
  uniform: "/family",
  waiver: "/waiver",
  checkin: "/visits",
  maps: "https://www.google.com/maps/search/?api=1&query=3804+S.+Elm+Pl.+Suite+A+Broken+Arrow+OK+74011",
  site: "https://prospectssports.club/",
  facebook: "https://www.facebook.com/ProspectsSportsAcademy/",
  instagram: "https://www.instagram.com/prospectssportsacademy/",
  /** Direct "write a review" link for the facility's Google Business Profile. */
  googleReview: `https://search.google.com/local/writereview?placeid=${GOOGLE_PLACE_ID}`,
  /** Stable Google Maps link for the Business Profile (customer ID, survives renames). */
  googleProfile: `https://www.google.com/maps?cid=${GOOGLE_CID}`,
} as const;

export function smsHref(tel: string, body: string) {
  const number = tel.replace(/[^\d+]/g, "");
  return `sms:${number}?body=${encodeURIComponent(body)}`;
}

export const AGE_GROUPS = [
  "4U",
  "5U",
  "6U",
  "7U",
  "8U",
  "9U",
  "10U",
  "11U",
  "12U",
  "13U",
  "14U",
  "15U",
  "16U",
  "17U",
  "18U",
] as const;

export const TRYOUT_AGE_GROUPS = [...AGE_GROUPS, "19U", "20U", "Adult"] as const;

export const SOFTBALL_AGES = ["10U", "12U", "14U", "16U"] as const;
// An intake request is not a reservation for an invented event.
export const TRYOUT_REQUEST_SESSION = "Individual tryout request";

export const CANCEL_POLICY = {
  fullRefundHours: 48,
  partialRefundHours: 24,
  partialRefundPct: 50,
  copy: "Cancel 48 hours ahead for a full refund. Between 24 and 48 hours: 50% refund. Inside 24 hours: no refund.",
  short: "48-hour full refund · 24–48 hours 50% · under 24 hours none",
} as const;

export const HOUSEHOLD_CAGE_PLAN_IDS = ["prospect", "all-star", "elite-family"] as const;

export type RentalId = "individual" | "team" | "field";

export const RENTALS: {
  id: RentalId;
  name: string;
  price: number;
  unit: string;
  summary: string;
  lanes: string;
}[] = [
  {
    id: "individual",
    name: "Individual cage",
    price: dollars("individual"),
    unit: "/ hour",
    summary: "One cage. Focused hitting or pitching work.",
    lanes: "Lanes 1, 2, 5, 6, 7",
  },
  {
    id: "team",
    name: "Team cage",
    price: dollars("team"),
    unit: "/ hour",
    summary: "One cage. Space for your team's next workout.",
    lanes: "Lanes 1, 2, 5, 6, 7",
  },
  {
    id: "field",
    name: "Fielding area",
    price: dollars("field"),
    unit: "/ hour",
    summary: "Combined lanes 3–4 for defensive repetitions.",
    lanes: "Cages 3 and 4",
  },
];

export const MEMBERSHIPS = [
  {
    name: "Prospect",
    price: dollars("prospect"),
    period: "/ month",
    hours: 2,
    hourly: `${formatMoney(Math.round(PRICES.prospect / 2))} / included hour`,
    bestFor: "One athlete · two sessions a month",
    savings: `${formatMoney(2 * PRICES.individual - PRICES.prospect)} vs two drop-in hours`,
    featured: false,
    perks: ["Two 1-hour cage rentals included", "Household athletes only — not for team practices"],
  },
  {
    name: "All-Star",
    price: dollars("all-star"),
    period: "/ month",
    hours: 4,
    hourly: `${formatMoney(Math.round(PRICES["all-star"] / 4))} / included hour`,
    bestFor: "The weekly trainer",
    savings: `${formatMoney(4 * PRICES.individual - PRICES["all-star"])} vs four drop-in hours`,
    featured: true,
    perks: [
      "Four 1-hour cage rentals included",
      "Household athletes only — not for team practices",
    ],
  },
  {
    name: "Elite Family",
    price: dollars("elite-family"),
    period: "/ month",
    hours: 6,
    hourly: `${formatMoney(Math.round(PRICES["elite-family"] / 6))} / included hour`,
    bestFor: "Two household athletes",
    savings: "Six hours to split across the household",
    featured: false,
    perks: [
      "Six 1-hour cage rentals, shared",
      "Two household athletes",
      "Household use only — not for team practices",
    ],
  },
] as const;

const TEAM_MEMBERSHIP_NET_RATES = [
  {
    space: "One cage",
    rates: [
      { duration: "1 hour", price: 219 },
      { duration: "90 min", price: 329 },
      { duration: "2 hours", price: 439 },
    ],
  },
  {
    space: "Two cages",
    rates: [
      { duration: "1 hour", price: 399 },
      { duration: "90 min", price: 599 },
      { duration: "2 hours", price: 799 },
    ],
  },
  {
    space: "Field / team area",
    rates: [
      { duration: "1 hour", price: 289 },
      { duration: "90 min", price: 429 },
      { duration: "2 hours", price: 549 },
    ],
  },
] as const;

export const TEAM_MEMBERSHIPS = TEAM_MEMBERSHIP_NET_RATES.map((row) => ({
  ...row,
  rates: row.rates.map((rate) => ({
    ...rate,
    price: processingInclusiveCents(rate.price * 100, 100) / 100,
  })),
}));

export const LESSONS = [
  {
    name: "New Pitcher Assessment",
    detail: "75 minutes · required entry point",
    dest: "lessons" as const,
    prices: [{ label: "75 min", price: dollars("s1") }],
  },
  {
    name: "Hitting Assessment",
    detail: "60 minutes · swing, contact, power",
    dest: "lessons" as const,
    prices: [{ label: "60 min", price: dollars("s9") }],
  },
  {
    name: "Private 30",
    detail: "Pitching, hitting, or catching",
    dest: "lessons" as const,
    prices: [{ label: "30 min", price: dollars("s2") }],
  },
  {
    name: "Private 60",
    detail: "Pitching, hitting, catching, or fielding",
    dest: "lessons" as const,
    prices: [{ label: "60 min", price: dollars("s3") }],
  },
] as const;

export const LANES = [
  {
    id: "1",
    name: "Mound lane",
    size: "75 × 14 ft",
    use: "Pitching and bullpen work",
    tone: "maroon" as const,
  },
  {
    id: "2",
    name: "Mound lane",
    size: "75 × 14 ft",
    use: "Pitching and bullpen work",
    tone: "maroon" as const,
  },
  {
    id: "3–4",
    name: "Combined fielding area",
    size: "70 × 28 ft",
    use: "Defensive repetitions and team stations",
    tone: "navy" as const,
    tall: true,
  },
  {
    id: "5",
    name: "Machine lane",
    size: "60 × 14 ft",
    use: "Pitching machine work",
    tone: "ink" as const,
  },
  {
    id: "6",
    name: "Hitting lane",
    size: "60 × 14 ft",
    use: "Tee work, front toss, and live hitting",
    tone: "powder" as const,
  },
  {
    id: "7",
    name: "Dual-use lane",
    size: "60 × 14 ft",
    use: "Softball machine and baseball hitting",
    tone: "maroon" as const,
  },
] as const;

/** One row per rentable space. Lanes 3–4 book together as the fielding area. */
export const BOOKABLE_LANES = [
  { id: "1", name: "Lane 1 · Mound", group: "cage" as const, size: "75 × 14 ft" },
  { id: "2", name: "Lane 2 · Mound", group: "cage" as const, size: "75 × 14 ft" },
  { id: "3-4", name: "Lanes 3–4 · Fielding", group: "field" as const, size: "70 × 28 ft" },
  { id: "5", name: "Lane 5 · Machine", group: "cage" as const, size: "60 × 14 ft" },
  { id: "6", name: "Lane 6 · Hitting", group: "cage" as const, size: "60 × 14 ft" },
  { id: "7", name: "Lane 7 · Dual-use", group: "cage" as const, size: "60 × 14 ft" },
] as const;

export type BookableLaneId = (typeof BOOKABLE_LANES)[number]["id"];

export const PEOPLE = [
  {
    name: "Facility desk",
    role: "Cages, paid bookings, arriving today",
    phoneDisplay: "(918) 922-8114",
    tel: "+19189228114",
    action: "Call the desk",
    href: "tel:+19189228114",
  },
  {
    name: "Coach Steve",
    role: "Lessons, development, member access",
    phoneDisplay: "(918) 760-2719",
    tel: "+19187602719",
    action: "Text Coach Steve",
    href: "sms:+19187602719",
  },
] as const;

export const FIRST_VISIT = [
  {
    title: "Pay to book your time",
    body: "Choose an available time and pay online. Your lane is booked only after successful payment. Selecting a time does not block it.",
  },
  {
    title: "Sign the annual waiver",
    body: "Parent or guardian signs for athletes under 18. One waiver covers the year.",
  },
  {
    title: "Know the door",
    body: "3804 S. Elm Pl., Suite A, Broken Arrow. Arrive at your paid booking’s start time.",
  },
  {
    title: "Bring the basics",
    body: "Turf or indoor shoes, water, and a helmet if you are hitting live.",
  },
] as const;

export const PAY_METHODS = [
  {
    id: "card",
    name: "Debit or credit",
    preferred: true,
    note: "Payment is required to confirm a booking. Booking is unavailable until secure payment is active.",
  },
] as const;

export const FAQ = [
  {
    q: "How do I book a cage?",
    a: "Choose an available cage and time, then pay online. Your booking is confirmed only after successful payment. Unpaid selections do not block time.",
  },
  {
    q: "What does a cage hour cost?",
    a: "See Book for current hourly rates and Memberships for current cage passes. All households may book up to 14 days ahead.",
  },
  {
    q: "Are you open during the day?",
    a: "Yes. Monday–Friday 10 AM–9 PM, Saturday 10 AM–8 PM and Sunday 12–8 PM, with a paid booking. Lesson times also depend on each coach’s schedule. Tryout requests are open for all baseball and softball age groups.",
  },
  {
    q: "Can I rent more than one cage at the same time?",
    a: "Yes. Book one lane or several — same start time and duration — and pay for all of them in one checkout. Coaches often take two hitting lanes, or a lane plus the fielding area.",
  },
  {
    q: "Do you offer baseball and softball?",
    a: "Yes. Baseball and softball both train here. Lane 7 is the dual-use machine and hitting lane. Choose baseball or softball when you add each athlete in your account.",
  },
  {
    q: "I’m new. Where do I start?",
    a: "Book a cage for independent practice. For coaching, book any lesson or monthly plan; no assessment is required. Your first lesson doubles as your assessment, at the normal lesson price. See Train for current lesson and monthly-plan prices.",
  },
  {
    q: "What if I need to cancel?",
    a: "Cancel 48 hours ahead for a full refund. Between 24 and 48 hours you receive a 50% refund. Inside 24 hours there is no refund. Same window for cages, lessons, packages, and the current month of a membership. You can stop auto-renew anytime.",
  },
] as const;

export const PROOF = [
  { label: "Est.", value: "2008" },
  { label: "Facility", value: "7 lanes" },
  { label: "Booking", value: "Online booking" },
  { label: "Tryouts", value: "Free evals" },
] as const;

export const SERVICES = [
  {
    n: "01",
    eyebrow: "Put in the reps",
    title: "Cage rentals",
    to: "/book",
    image: "/brand/facility.jpg",
    alt: "Indoor batting cages at Prospects",
  },
  {
    n: "02",
    eyebrow: "Build your game",
    title: "Private lessons",
    to: "/training",
    image: "/brand/training.jpg",
    alt: "Coach working with athletes at Prospects",
  },
  {
    n: "03",
    eyebrow: "Find your team",
    title: "Teams & tryouts",
    to: "/teams",
    image: "/brand/team.jpg",
    alt: "Prospects athletes and coach on the field",
  },
] as const;
