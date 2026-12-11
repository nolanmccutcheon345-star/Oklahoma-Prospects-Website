import { z } from "zod";

/** Fixed answers for "How did you hear about us?" (no free text, so no PII). */
export const HEARD_ABOUT_OPTIONS = [
  { value: "google_search", label: "Google search" },
  { value: "google_maps", label: "Google Maps" },
  { value: "facebook", label: "Facebook" },
  { value: "instagram", label: "Instagram" },
  { value: "nextdoor", label: "Nextdoor" },
  { value: "friend_family", label: "Friend or family" },
  { value: "coach_team", label: "Coach or team" },
  { value: "event_tournament", label: "Event or tournament" },
  { value: "drove_by", label: "Drove by" },
  { value: "returning", label: "I've trained here before" },
  { value: "other", label: "Other" },
] as const;
export type HeardAbout = (typeof HEARD_ABOUT_OPTIONS)[number]["value"];
export const HEARD_ABOUT_VALUES = HEARD_ABOUT_OPTIONS.map((o) => o.value) as [
  HeardAbout,
  ...HeardAbout[],
];
export function heardAboutLabel(value: string) {
  return HEARD_ABOUT_OPTIONS.find((o) => o.value === value)?.label ?? value;
}

const UTM_PATTERN = /^[a-z0-9 _.+/:-]{1,100}$/;
/** Lower-case, trim and length-limit a campaign tag; anything else is dropped. */
export function normalizeUtm(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const clean = value.trim().toLowerCase().slice(0, 100);
  return UTM_PATTERN.test(clean) ? clean : undefined;
}
const utm = z.string().regex(UTM_PATTERN).optional();
export const acquisitionInput = z
  .object({
    heardAbout: z.enum(HEARD_ABOUT_VALUES).optional(),
    utmSource: utm,
    utmMedium: utm,
    utmCampaign: utm,
    firstSeenAt: z.string().datetime().optional(),
  })
  .strict()
  .refine((v) => v.heardAbout || v.utmSource || v.utmMedium || v.utmCampaign, {
    message: "Nothing to record.",
  });
export type AcquisitionInput = z.infer<typeof acquisitionInput>;

/** First-party browser storage only; nothing is sent to third parties. */
export const ACQUISITION_STORAGE_KEY = "psa.acquisition.v1";
const MAX_AGE_MS = 90 * 86_400_000;
type Stored = Partial<AcquisitionInput> & { savedAt?: string };

function readStored(storage: Storage): Stored | null {
  try {
    const raw = storage.getItem(ACQUISITION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Stored;
    if (!parsed || typeof parsed !== "object") return null;
    const saved = Date.parse(parsed.savedAt ?? "");
    if (!Number.isFinite(saved) || Date.now() - saved > MAX_AGE_MS) {
      storage.removeItem(ACQUISITION_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
function writeStored(storage: Storage, value: Stored) {
  try {
    storage.setItem(ACQUISITION_STORAGE_KEY, JSON.stringify(value));
  } catch {
    /* storage unavailable (private mode); attribution is optional */
  }
}

/** Save first-touch UTM tags from the landing URL. Never overwrites an earlier touch. */
export function captureFirstTouch(storage: Storage, href: string, now = new Date()) {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return;
  }
  const source = normalizeUtm(url.searchParams.get("utm_source"));
  const medium = normalizeUtm(url.searchParams.get("utm_medium"));
  const campaign = normalizeUtm(url.searchParams.get("utm_campaign"));
  if (!source && !medium && !campaign) return;
  const existing = readStored(storage);
  if (existing?.utmSource || existing?.utmMedium || existing?.utmCampaign) return;
  writeStored(storage, {
    ...existing,
    utmSource: source,
    utmMedium: medium,
    utmCampaign: campaign,
    firstSeenAt: now.toISOString(),
    savedAt: existing?.savedAt ?? now.toISOString(),
  });
}

/** Remember the optional sign-up answer until the new account's first signed-in visit. */
export function rememberHeardAbout(storage: Storage, heardAbout: string, now = new Date()) {
  if (!HEARD_ABOUT_VALUES.includes(heardAbout as HeardAbout)) return;
  const existing = readStored(storage);
  writeStored(storage, {
    ...existing,
    heardAbout: heardAbout as HeardAbout,
    savedAt: existing?.savedAt ?? now.toISOString(),
  });
}

/** The validated payload waiting to be saved with the account, if any. */
export function pendingAcquisition(storage: Storage): AcquisitionInput | null {
  const stored = readStored(storage);
  if (!stored) return null;
  const candidate = {
    heardAbout: stored.heardAbout,
    utmSource: stored.utmSource,
    utmMedium: stored.utmMedium,
    utmCampaign: stored.utmCampaign,
    firstSeenAt: stored.firstSeenAt,
  };
  const parsed = acquisitionInput.safeParse(
    Object.fromEntries(Object.entries(candidate).filter(([, v]) => v !== undefined)),
  );
  return parsed.success ? parsed.data : null;
}
export function clearAcquisition(storage: Storage) {
  try {
    storage.removeItem(ACQUISITION_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * After the save request finishes: clear the stored values once the server has
 * answered (saved, or deliberately not recorded, e.g. an older account), so a later
 * new account on the same browser never inherits them. Keep them only if the
 * request failed, so a later visit can retry.
 */
export function settleAcquisition(storage: Storage, outcome: { saved: boolean }) {
  if (!pendingAcquisition(storage)) return "nothing" as const;
  if (!outcome.saved) return "kept" as const;
  clearAcquisition(storage);
  return "cleared" as const;
}
/** Sign-out: drop any unsaved source values from this shared browser. */
export function clearAcquisitionOnSignOut(storage: Storage) {
  clearAcquisition(storage);
}
