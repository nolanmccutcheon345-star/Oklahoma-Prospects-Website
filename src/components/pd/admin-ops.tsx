import { MembershipPresentationEditor } from "@/components/membership-presentation-editor";
import { InvitationDelivery } from "@/components/invitation-delivery";
import { readServicePresentation, currentCageBenefit } from "@/lib/service-presentation";
import { FinancialIdentityAdmission } from "@/components/finance/financial-identity-admission";
import { PersonEditor } from "@/components/staff/person-editor";
import { formatDollars } from "@/lib/pricing";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ArmConfirm } from "@/components/pd/polish";
import { CoachEducationProgress } from "@/components/pd/education";
import { useDevelopment } from "@/lib/pd/context";
import {
  SERVICE_KINDS,
  deleteAccount,
  deleteStaff,
  getAdminLessonTerms,
  listAccounts,
  saveAccount,
  saveService,
  saveStaff,
  type ClubAccount,
  type ClubService,
  type ClubStaff,
  type ServiceInput,
  type ServiceKind,
} from "@/lib/ops";
import type { ClubRole } from "@/lib/club-data";
import { getOwnerServiceDrafts } from "@/lib/coordinator/organization-services-api";
import type { OrganizationService } from "@/lib/coordinator/organization-services-contracts";

const fieldClass =
  "mt-1.5 block min-h-11 w-full rounded-md border border-line bg-paper-2 px-3 text-ink";

function emptyService(kind: ServiceKind): ServiceInput {
  return {
    kind,
    name: "",
    discipline:
      kind === "lesson" ? "Pitching" : kind === "cage" || kind === "cage_plan" ? "Cage" : "",
    price: 0,
    minutes: kind === "cage" ? 60 : 0,
    purpose: "",
    entry: false,
    group_session: false,
    requires_assessment: false,
    credits: 0,
    remote: 0,
    expires_days: 0,
    hours: kind === "cage" ? 1 : 0,
    featured: false,
    detail: "",
    includes: [],
    unit: kind === "cage" ? "/ hour" : "",
    lanes: "",
    period: kind === "cage_plan" || kind === "membership" ? "/ month" : "",
    hourly: "",
    bestFor: "",
    savings: "",
    perks: [],
    active: true,
  };
}

function fromRow(row: ClubService, basisVersion?: number): ServiceInput {
  return {
    id: row.id,
    basisVersion,
    kind: row.kind,
    name: row.name,
    discipline: row.discipline,
    price: row.price,
    minutes: row.minutes,
    purpose: row.purpose,
    entry: row.entry,
    group_session: row.group_session,
    requires_assessment: row.requires_assessment,
    credits: row.credits,
    remote: row.remote,
    expires_days: row.expires_days,
    hours: row.hours,
    featured: row.featured,
    detail: row.detail,
    includes: row.includes,
    unit: row.unit,
    lanes: row.lanes,
    period: row.period,
    hourly: row.hourly,
    bestFor: row.bestFor,
    savings: row.savings,
    perks: row.perks,
    ...(row.kind === "cage" ? { halfHourPrice: row.halfHourPrice ?? null } : {}),
    active: row.active,
    sort_order: row.sort_order,
    ...(row.kind === "cage_plan"
      ? {
          presentation: {
            ...readServicePresentation(row.presentation),
            status: row.active
              ? readServicePresentation(row.presentation).status
              : ("archived" as const),
            benefits: readServicePresentation(row.presentation).benefits.length
              ? readServicePresentation(row.presentation).benefits
              : (row.perks.length ? row.perks : row.includes).map((text) => ({
                  text: currentCageBenefit(text),
                  icon: "baseball" as const,
                })),
          },
          presentationRevision: row.presentationRevision || 0,
        }
      : {}),
  };
}

function NumberField({
  label,
  value,
  onChange,
  step = 1,
}: {
  label: string;
  step?: number;
  value: number;
  onChange: (n: number) => void;
}) {
  return (
    <label className="text-sm font-semibold">
      {label}
      <input
        type="number"
        step={step}
        min={0}
        value={Number.isFinite(value) ? value : 0}
        onChange={(event) => onChange(Number(event.target.value) || 0)}
        className={fieldClass}
      />
    </label>
  );
}

function CheckField({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      {label}
    </label>
  );
}

export function AdminServicesDesk() {
  const [basisVersion, setBasisVersion] = useState<number>();
  const [loaded, setLoaded] = useState(false);
  const [rows, setRows] = useState<ClubService[]>([]);
  const [filter, setFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [state, setState] = useState("active");
  const [editing, setEditing] = useState<ServiceInput | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [drafts, setDrafts] = useState<OrganizationService[]>([]);
  const [draftId, setDraftId] = useState("");
  const [draftReviewed, setDraftReviewed] = useState(false);
  const [draftPrice, setDraftPrice] = useState("");
  const [financialTermsConfirmed, setFinancialTermsConfirmed] = useState(false);
  const pending = useRef(false);
  const generation = useRef(0);
  const mounted = useRef(false);
  async function refresh() {
    const request = ++generation.current;
    try {
      const [result, nextDrafts] = await Promise.all([
        getAdminLessonTerms(),
        getOwnerServiceDrafts(),
      ]);
      if (!mounted.current || request !== generation.current) return;
      setRows(result.services);
      setBasisVersion(result.basisVersion);
      setDrafts(nextDrafts);
      setDraftReviewed(false);
      setLoaded(true);
    } catch (cause) {
      if (mounted.current && request === generation.current) {
        setRows([]);
        setDrafts([]);
        setLoaded(false);
      }
      throw cause;
    }
  }
  useEffect(() => {
    mounted.current = true;
    refresh().catch((e) => {
      if (mounted.current) setError(e instanceof Error ? e.message : "Could not load services.");
    });
    return () => {
      mounted.current = false;
    };
  }, []);
  const selectedDraft = drafts.find((draft) => draft.id === draftId) || drafts[0];
  const adoptingDraft = editing?.operationalDraftRevision !== undefined;
  function openEditor(input: ServiceInput) {
    setEditing(input);
    setDraftPrice("");
    setFinancialTermsConfirmed(false);
    setError("");
  }
  const visible = rows.filter(
    (row) =>
      (filter === "all" || row.kind === filter) &&
      (!search || row.name.toLowerCase().includes(search.toLowerCase())) &&
      (state === "all" || row.active === (state === "active")),
  );
  async function onSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || pending.current) return;
    if (
      adoptingDraft &&
      (!financialTermsConfirmed ||
        !draftPrice.trim() ||
        !Number.isFinite(Number(draftPrice)) ||
        Number(draftPrice) <= 0)
    ) {
      setError(
        "Enter a positive customer price and explicitly confirm the reviewed financial terms.",
      );
      return;
    }
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await saveService({
        data: adoptingDraft
          ? { ...editing, price: Number(draftPrice), operationalDraftConfirmed: true }
          : editing,
      });
      if (!mounted.current) return;
      setEditing(null);
      await refresh();
    } catch (err) {
      if (mounted.current && adoptingDraft) setFinancialTermsConfirmed(false);
      if (mounted.current)
        setError(err instanceof Error ? err.message : "Could not save that service.");
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-2xl">Services & Pricing</h3>
          <p className="mt-2 text-sm">
            Save names and final customer prices here. Active services appear across the site and
            checkout. Changes apply to new purchases; existing paid bookings and subscriptions
            retain their agreed prices.
          </p>
          <p className="mt-1 text-sm text-muted">
            Lessons, packages, memberships, cages. Changes show on Train, Book, and Pay.
          </p>
          <p className="mt-2 rounded-lg bg-paper-2 p-3 text-sm">
            To feature a cage pass or monthly plan on the public Memberships page, edit that service
            and turn on Featured. Use one featured plan at a time. No catalog change is saved until
            you press Save.
          </p>
        </div>
        <Button
          type="button"
          disabled={busy || !loaded}
          onClick={() => openEditor({ ...emptyService("lesson"), basisVersion })}
        >
          Add service
        </Button>
      </div>
      <section
        className="mt-4 grid gap-3 rounded-2xl border border-line p-4"
        aria-label="Owner service draft approval"
      >
        <h4 className="text-xl">Operational drafts awaiting approval</h4>
        <p className="text-sm">
          These drafts have no approved financial terms and cannot be purchased. Review the
          metadata, enter a customer price, and approve the service here.
        </p>
        <Button
          type="button"
          variant="outlineDark"
          disabled={busy}
          onClick={() => {
            setEditing(null);
            setDraftReviewed(false);
            setError("");
            void refresh().catch((cause) => {
              if (mounted.current)
                setError(cause instanceof Error ? cause.message : "Could not reload services.");
            });
          }}
        >
          Reload Services & Drafts
        </Button>
        {!loaded ? (
          <p role="status">
            {error
              ? "Draft review is unavailable until services reload successfully."
              : "Loading service drafts…"}
          </p>
        ) : !selectedDraft ? (
          <p>No service drafts await owner approval.</p>
        ) : (
          <>
            <label className="grid gap-1 text-sm">
              Draft to review
              <select
                className="office-control"
                value={selectedDraft.id}
                disabled={busy || editing !== null}
                onChange={(event) => {
                  setDraftId(event.target.value);
                  setDraftReviewed(false);
                }}
              >
                {drafts.map((draft) => (
                  <option key={draft.id} value={draft.id}>
                    {draft.name} ·{" "}
                    {SERVICE_KINDS.find((kind) => kind.id === draft.kind)?.label || draft.kind}
                  </option>
                ))}
              </select>
            </label>
            <p className="text-sm">
              {selectedDraft.discipline || "No discipline specified"} · Revision{" "}
              {selectedDraft.revision}
            </p>
            <p className="text-sm">{selectedDraft.purpose || "No public summary."}</p>
            <p className="text-sm whitespace-pre-wrap">
              {selectedDraft.detail || "No public description."}
            </p>
            <p className="text-sm">
              Display order: {selectedDraft.sortOrder} ·{" "}
              {selectedDraft.featured ? "Featured" : "Standard display"}
            </p>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={draftReviewed}
                disabled={busy || editing !== null}
                onChange={(event) => setDraftReviewed(event.target.checked)}
              />
              I reviewed this draft and want to set its owner-approved financial terms.
            </label>
            <Button
              type="button"
              disabled={busy || editing !== null || !draftReviewed}
              onClick={() => {
                if (!draftReviewed || !selectedDraft) return;
                openEditor({
                  ...emptyService(selectedDraft.kind),
                  id: selectedDraft.id,
                  kind: selectedDraft.kind,
                  name: selectedDraft.name,
                  discipline: selectedDraft.discipline,
                  purpose: selectedDraft.purpose,
                  detail: selectedDraft.detail,
                  featured: selectedDraft.featured,
                  sort_order: selectedDraft.sortOrder,
                  basisVersion,
                  operationalDraftRevision: selectedDraft.revision,
                  operationalDraftConfirmed: true,
                  active: false,
                });
              }}
            >
              Review Pricing & Approve Draft
            </Button>
          </>
        )}
      </section>
      <div className="my-4 grid gap-3 sm:grid-cols-3">
        <label className="grid gap-1 text-sm">
          Search services
          <input
            type="search"
            className="office-control"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <label className="grid gap-1 text-sm">
          Category
          <select
            className="office-control"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="all">All categories</option>
            {SERVICE_KINDS.map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Status
          <select
            className="office-control"
            value={state}
            onChange={(e) => setState(e.target.value)}
          >
            <option value="active">Active</option>
            <option value="archived">Archived</option>
            <option value="all">All</option>
          </select>
        </label>
      </div>
      {error && !editing && <p role="alert">{error}</p>}
      {editing ? (
        <form
          onSubmit={onSave}
          onChange={(event) => {
            if (
              adoptingDraft &&
              (event.target as HTMLFormElement).name !== "financialTermsConfirmed"
            )
              setFinancialTermsConfirmed(false);
          }}
          className="mt-4 grid gap-3 rounded-2xl bg-paper-2 p-5 shadow-border"
        >
          <fieldset disabled={busy} className="contents">
            <p className="text-xs font-semibold tracking-[0.16em] text-maroon uppercase">
              {editing.id ? `Edit ${editing.name}` : "New service"}
            </p>
            <label className="text-sm font-semibold">
              Type
              <select
                value={editing.kind}
                disabled={adoptingDraft}
                onChange={(event) =>
                  setEditing({
                    ...editing,
                    kind: event.target.value as ServiceKind,
                    ...(event.target.value === "cage_plan"
                      ? {
                          presentation: {
                            ...readServicePresentation(undefined),
                            status: "draft" as const,
                          },
                          presentationRevision: 0,
                          active: false,
                          period: "/ month",
                        }
                      : { presentation: undefined, presentationRevision: undefined }),
                  })
                }
                className={fieldClass}
              >
                {SERVICE_KINDS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm font-semibold">
              Name
              <input
                required
                value={editing.name}
                onChange={(event) => setEditing({ ...editing, name: event.target.value })}
                className={fieldClass}
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              {adoptingDraft ? (
                <label className="text-sm font-semibold">
                  Price ($)
                  <input
                    type="number"
                    required
                    min={0.01}
                    max={100000}
                    step={0.01}
                    value={draftPrice}
                    onChange={(event) => {
                      setDraftPrice(event.target.value);
                      setFinancialTermsConfirmed(false);
                    }}
                    className={fieldClass}
                  />
                </label>
              ) : (
                <NumberField
                  label="Price ($)"
                  step={0.01}
                  value={editing.price}
                  onChange={(price) => setEditing({ ...editing, price })}
                />
              )}
              {editing.kind !== "cage_plan" && (
                <NumberField
                  label="Minutes"
                  value={editing.minutes}
                  onChange={(minutes) => setEditing({ ...editing, minutes })}
                />
              )}
            </div>
            {editing.kind === "cage" && (
              <div>
                <NumberField
                  label="30-minute price ($, optional)"
                  step={0.01}
                  value={editing.halfHourPrice ?? 0}
                  onChange={(halfHourPrice) =>
                    setEditing({ ...editing, halfHourPrice: halfHourPrice > 0 ? halfHourPrice : null })
                  }
                />
                <p className="mt-1 text-xs text-muted">
                  Charged for a 30-minute booking of this space. Leave at 0 to pro-rate the hourly
                  price. Bookings of 60 minutes or more always use the hourly price.
                </p>
              </div>
            )}
            <label className="text-sm font-semibold">
              Short description
              <input
                value={editing.purpose}
                onChange={(event) => setEditing({ ...editing, purpose: event.target.value })}
                className={fieldClass}
              />
            </label>
            <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
              <input
                type="checkbox"
                className="size-6 shrink-0"
                checked={editing.featured}
                onChange={(event) => setEditing({ ...editing, featured: event.target.checked })}
              />
              Featured — shows a Featured badge and maroon highlight on the public card
            </label>
            {editing.kind === "cage_plan" ? (
              <MembershipPresentationEditor value={editing} onChange={setEditing} services={rows} />
            ) : (
              <CheckField
                label="Active (visible on the site)"
                checked={editing.active}
                onChange={(active) => setEditing({ ...editing, active })}
              />
            )}
            {adoptingDraft && (
              <>
                <p className="text-sm">
                  Saving approves this draft's financial terms. Enable Active to publish it for new
                  purchases. Saving inactive keeps it archived until a separate operational
                  reactivation. Existing paid purchases keep their agreed terms.
                </p>
                <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
                  <input
                    type="checkbox"
                    name="financialTermsConfirmed"
                    checked={financialTermsConfirmed}
                    onChange={(event) => setFinancialTermsConfirmed(event.target.checked)}
                  />
                  I approve this service and its reviewed financial terms.
                </label>
              </>
            )}
            {error ? <p className="text-sm text-maroon">{error}</p> : null}
            <div className="flex gap-2">
              <Button
                type="submit"
                disabled={
                  busy || (adoptingDraft && (!financialTermsConfirmed || !draftPrice.trim()))
                }
              >
                {busy ? "Saving…" : "Save"}
              </Button>
              <Button
                type="button"
                variant="outlineDark"
                disabled={busy}
                onClick={() => {
                  setEditing(null);
                  setFinancialTermsConfirmed(false);
                  setDraftReviewed(false);
                  setError("");
                }}
              >
                Cancel
              </Button>
            </div>
          </fieldset>
        </form>
      ) : null}
      {!loaded && !error && <p role="status">Loading services…</p>}
      {loaded && !visible.length && <p>No services match these filters.</p>}
      <ul className="mt-4 grid gap-2">
        {visible.map((row) => (
          <li key={row.id} className="rounded-2xl bg-paper-2 p-4 shadow-border">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-display text-xl uppercase">{row.name}</p>
                <p className="text-sm text-muted">
                  {SERVICE_KINDS.find((k) => k.id === row.kind)?.label || row.kind}
                  {row.minutes ? ` · ${row.minutes} min` : ""} ·{" "}
                  {row.active ? "Active" : "Archived"}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="font-display text-2xl">{formatDollars(row.price)}</p>
                <p className="text-xs text-muted">
                  {row.kind === "cage"
                    ? row.halfHourPrice !== undefined
                      ? `per hour · 30 min ${formatDollars(row.halfHourPrice)}`
                      : "per hour"
                    : ["membership", "cage_plan"].includes(row.kind)
                      ? "per month"
                      : row.kind === "package"
                        ? "per package"
                        : "per session"}
                </p>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outlineDark"
                size="sm"
                disabled={busy}
                onClick={() => openEditor(fromRow(row, basisVersion))}
              >
                Edit
              </Button>
              <details>
                <summary className="min-h-11 cursor-pointer px-3 py-2 text-sm">
                  More actions
                </summary>
                <p className="max-w-sm text-xs text-muted">
                  Archiving removes this service from the public catalog and keeps its booking
                  history.
                </p>
                <Button
                  type="button"
                  variant="outlineDark"
                  size="sm"
                  disabled={busy}
                  onClick={async () => {
                    if (pending.current) return;
                    pending.current = true;
                    setBusy(true);
                    setError("");
                    try {
                      await saveService({
                        data: {
                          ...fromRow(row),
                          active: !row.active,
                          ...(row.kind === "cage_plan"
                            ? {
                                presentation: {
                                  ...readServicePresentation(row.presentation),
                                  status: row.active
                                    ? ("archived" as const)
                                    : ("published" as const),
                                },
                              }
                            : {}),
                          basisVersion,
                        },
                      });
                      await refresh();
                    } catch (e) {
                      setError(e instanceof Error ? e.message : "Could not update service.");
                    } finally {
                      pending.current = false;
                      setBusy(false);
                    }
                  }}
                >
                  {row.active ? "Archive Service" : "Restore Service"}
                </Button>
              </details>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function AdminStaffDesk() {
  const [basisVersion, setBasisVersion] = useState<number>();
  const [editingBasisVersion, setEditingBasisVersion] = useState<number>();
  const [services, setServices] = useState<ClubService[]>([]);
  const [offerings, setOfferings] = useState<{ serviceId: string; profitSplit: number }[]>([]);
  const [staff, setStaff] = useState<ClubStaff[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    role: "coach" as ClubRole,
    access_notes: "",
    active: true,
    createLogin: false,
    password: "",
  });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const { data } = useDevelopment();
  async function refresh() {
    const result = await getAdminLessonTerms();
    setStaff(result.staff);
    setBasisVersion(result.basisVersion);
    setServices(result.services.filter((service) => service.kind === "lesson"));
  }
  useEffect(() => {
    refresh().catch(() => setError("Could not load coaches and services. Please reload."));
  }, []);
  async function onSave(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await saveStaff({
        data: {
          id: editingId === "new" ? undefined : (editingId ?? undefined),
          name: form.name,
          email: form.email,
          phone: form.phone,
          role: form.role,
          access_notes: form.access_notes,
          active: form.active,
          createLogin: form.createLogin,
          offerings,
          basisVersion: editingBasisVersion,
        },
      });
      setEditingId(null);
      await refresh();
      setNotice(saved.invitation || "Coach and service assignments saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save that coach.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section>
      {notice ? (
        <p role="status" className="mb-3">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mb-3 text-maroon">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-2xl">Coach services</h3>
          <p className="mt-1 text-sm text-muted">
            Choose the assessments, lessons and video reviews each coach offers. Package and
            membership sessions use these same assignments. Saved shares apply to future bookings;
            booked lessons retain their approved instructor terms.
          </p>
        </div>
        <Button
          type="button"
          onClick={() => {
            setEditingId("new");
            setEditingBasisVersion(basisVersion);
            setOfferings([]);
            setError("");
            setNotice("");
            setForm({
              name: "",
              email: "",
              phone: "",
              role: "coach",
              access_notes: "",
              active: true,
              createLogin: false,
              password: "",
            });
          }}
        >
          Add coach
        </Button>
      </div>
      {editingId ? (
        <form
          onSubmit={onSave}
          className="mt-4 grid gap-3 rounded-2xl bg-paper-2 p-5 shadow-border"
        >
          <label className="text-sm font-semibold">
            Name
            <input
              required
              className={fieldClass}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </label>
          <label className="text-sm font-semibold">
            Email
            <input
              required
              className={fieldClass}
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          </label>
          <fieldset className="grid gap-3" disabled={busy}>
            <legend className="font-semibold">Services this coach offers</legend>
            <p className="text-sm text-muted">
              Check each service this coach may teach. An unchecked service cannot be booked with
              this coach. Existing bookings stay on the calendar.
            </p>
            {services.length ? (
              Array.from(new Set(services.map((service) => service.discipline || "Other"))).map(
                (discipline) => (
                  <fieldset
                    key={discipline}
                    className="grid gap-2 rounded-lg border border-line p-3"
                  >
                    <legend className="px-1 font-semibold">{discipline}</legend>
                    {services
                      .filter((service) => (service.discipline || "Other") === discipline)
                      .map((service) => {
                        const assigned = offerings.find((offer) => offer.serviceId === service.id);
                        return (
                          <div
                            key={service.id}
                            className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-paper p-3"
                          >
                            <label className="flex min-h-11 flex-1 items-center gap-3">
                              <input
                                type="checkbox"
                                className="h-5 w-5 shrink-0"
                                checked={Boolean(assigned)}
                                onChange={(event) =>
                                  setOfferings((current) =>
                                    event.target.checked
                                      ? [...current, { serviceId: service.id, profitSplit: 60 }]
                                      : current.filter((offer) => offer.serviceId !== service.id),
                                  )
                                }
                              />
                              <span>
                                {service.name}
                                <span className="block text-sm text-muted">
                                  {service.minutes} min
                                  {!service.active ? " · Service inactive" : ""}
                                  {service.id === "s6"
                                    ? " · Enrollment awaits a group schedule"
                                    : ""}
                                </span>
                              </span>
                            </label>
                            {assigned ? (
                              <label className="text-sm">
                                Coach share (%)
                                <input
                                  aria-label={`Coach share for ${service.name}`}
                                  type="number"
                                  min={0}
                                  max={100}
                                  step={1}
                                  required
                                  className="ml-2 min-h-11 w-20 rounded-md border border-line bg-paper-2 px-2"
                                  value={assigned.profitSplit}
                                  onChange={(event) =>
                                    setOfferings((current) =>
                                      current.map((offer) =>
                                        offer.serviceId === service.id
                                          ? { ...offer, profitSplit: Number(event.target.value) }
                                          : offer,
                                      ),
                                    )
                                  }
                                />
                              </label>
                            ) : null}
                          </div>
                        );
                      })}
                  </fieldset>
                ),
              )
            ) : (
              <p>No lesson services are available. Add them in the service catalog first.</p>
            )}
            {!offerings.length ? (
              <p className="text-sm text-muted">
                No services selected. This coach will not appear in lesson booking.
              </p>
            ) : null}
          </fieldset>
          {editingId === "new" ? (
            <label className="flex min-h-11 items-center gap-3">
              <input
                type="checkbox"
                checked={form.createLogin}
                onChange={(event) => setForm({ ...form, createLogin: event.target.checked })}
              />
              Send a sign-in invitation to this coach
            </label>
          ) : null}
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save coach and services"}
            </Button>
            <Button type="button" variant="outlineDark" onClick={() => setEditingId(null)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
      <FinancialIdentityAdmission kind="instructor" onAdmitted={refresh} />
      <CoachEducationProgress
        coaches={staff.map((row) => ({ name: row.name, email: row.email, note: row.role }))}
      />
      <ul className="mt-4 grid gap-2">
        {staff.map((row) => (
          <li key={row.id} className="rounded-2xl bg-paper-2 p-4 shadow-border">
            <p className="font-display text-xl uppercase">{row.name}</p>
            <p className="text-sm text-muted">
              {row.email} · {row.active ? "Active" : "Deactivated"}
            </p>
            <p className="mt-2 text-sm">
              {row.offerings.length
                ? row.offerings.map((offer) => offer.service_name).join(" · ")
                : "No services assigned"}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outlineDark"
                size="sm"
                onClick={() => {
                  setEditingId(row.id);
                  setEditingBasisVersion(basisVersion);
                  setOfferings(
                    row.offerings.map((offer) => ({
                      serviceId: offer.service_id,
                      profitSplit: offer.profit_split,
                    })),
                  );
                  setError("");
                  setNotice("");
                  setForm({
                    name: row.name,
                    email: row.email,
                    phone: row.phone,
                    role: row.role,
                    access_notes: row.access_notes,
                    active: row.active,
                    createLogin: false,
                    password: "",
                  });
                }}
              >
                Edit coach & services
              </Button>
              <ArmConfirm
                label="Deactivate"
                armedLabel="Tap again to deactivate"
                onConfirm={async () => {
                  await deleteStaff({ data: { id: row.id, basisVersion } });
                  await refresh();
                }}
              />
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm text-muted">{data.coaches.length} on the development roster.</p>
    </section>
  );
}

export function AdminAccountsDesk({
  assignments = {},
  initialPerson,
}: {
  assignments?: Record<string, string>;
  initialPerson?: string;
}) {
  const [personId, setPersonId] = useState(initialPerson || " ".trim());
  const [invitationId, setInvitationId] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("active");
  const [loaded, setLoaded] = useState(false);
  const [rows, setRows] = useState<ClubAccount[]>([]);
  const [editing, setEditing] = useState<{
    userId?: string;
    name: string;
    email: string;
    role: ClubRole;
    playerName: string;
    password: string;
    owner?: boolean;
  } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  async function refresh() {
    setRows(await listAccounts());
    setLoaded(true);
  }
  useEffect(() => {
    refresh().catch((e) => setError(e instanceof Error ? e.message : "Could not load accounts."));
  }, []);
  const counts = useMemo(
    () => ({
      admin: rows.filter((row) => row.role === "admin").length,
      coach: rows.filter((row) => row.role === "coach").length,
      parent: rows.filter((row) => row.role === "parent").length,
      player: rows.filter((row) => row.role === "player").length,
    }),
    [rows],
  );
  async function onSave(event: React.FormEvent) {
    event.preventDefault();
    if (!editing) return;
    setBusy(true);
    setError("");
    try {
      const saved = await saveAccount({
        data: {
          userId: editing.userId,
          name: editing.name,
          email: editing.email,
          role: editing.role,
          playerName: editing.playerName,
        },
      });
      setEditing(null);
      if (saved.invitation) {
        setInvitationId(saved.id);
        setStatus("invited");
        setSearch(editing.email);
        setNotice(
          "Invitation saved. Review the message below, then choose Send invitation to email the link.",
        );
      } else setNotice("Changes saved.");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save that account.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section>
      {personId && (
        <PersonEditor
          key={personId}
          userId={personId}
          onClose={() => {
            setPersonId("");
            void refresh();
          }}
        />
      )}
      {notice ? (
        <p role="status" className="mb-3">
          {notice}
        </p>
      ) : null}
      {invitationId && (
        <div className="mb-5 rounded-2xl border border-navy p-4">
          <h3 className="text-xl">Finish sending your invitation</h3>
          <InvitationDelivery key={invitationId} id={invitationId} autoReview />
          <Button
            type="button"
            variant="outlineDark"
            size="sm"
            className="mt-3"
            onClick={() => setInvitationId("")}
          >
            Close invitation review
          </Button>
        </div>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-2xl">Users & Permissions</h3>
          <p className="mt-1 text-sm text-muted">
            Enter the recipient, review their invitation here, then choose Send invitation to email
            the link. Recipients choose their own password and verify their email. Check email
            delivery for the provider's result. Fee instructions are reviewed separately in Team
            Fees.
          </p>
        </div>
        <Button
          type="button"
          onClick={() =>
            setEditing({
              name: "",
              email: "",
              role: "parent",
              playerName: "",
              password: "",
              owner: false,
            })
          }
        >
          Invite User
        </Button>
      </div>
      <div className="my-4 grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm">
          Search users
          <input
            className="office-control"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <label className="grid gap-1 text-sm">
          Access status
          <select
            className="office-control"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="active">Active</option>
            <option value="invited">Invited</option>
            <option value="inactive">Inactive</option>
            <option value="all">All</option>
          </select>
        </label>
      </div>
      {error && !editing && <p role="alert">{error}</p>}
      <div className="mt-4 grid grid-cols-4 gap-2">
        {(["admin", "coach", "parent", "player"] as const).map((role) => (
          <div key={role} className="rounded-xl bg-paper-2 px-3 py-3 shadow-border">
            <p className="text-[0.65rem] font-semibold tracking-widest text-muted uppercase">
              {role}
            </p>
            <p className="pd-num font-display text-2xl">{counts[role]}</p>
          </div>
        ))}
      </div>
      {editing ? (
        <form
          onSubmit={onSave}
          className="mt-4 grid gap-3 rounded-2xl bg-paper-2 p-5 shadow-border"
        >
          <label className="text-sm font-semibold">
            Name
            <input
              required
              className={fieldClass}
              value={editing.name}
              onChange={(e) => setEditing({ ...editing, name: e.target.value })}
            />
          </label>
          <label className="text-sm font-semibold">
            Email
            <input
              required
              className={fieldClass}
              value={editing.email}
              onChange={(e) => setEditing({ ...editing, email: e.target.value })}
            />
          </label>
          <label className="text-sm font-semibold">
            Role
            <select
              className={fieldClass}
              value={editing.role}
              onChange={(e) => setEditing({ ...editing, role: e.target.value as ClubRole })}
            >
              <option value="admin">admin</option>
              <option value="coach">coach</option>
              <option value="parent">parent</option>
              <option value="player">player</option>
            </select>
          </label>
          {error ? <p className="text-sm text-maroon">{error}</p> : null}
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              {editing.userId ? "Save changes" : "Review invitation"}
            </Button>
            <Button type="button" variant="outlineDark" onClick={() => setEditing(null)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
      {!loaded && !error && <p role="status">Loading users…</p>}
      {loaded &&
        !rows.some(
          (row) =>
            (status === "all" || (row.status || "active") === status) &&
            (!search || `${row.name} ${row.email}`.toLowerCase().includes(search.toLowerCase())),
        ) && <p>No users match these filters.</p>}
      <ul className="mt-4 grid gap-2">
        {rows
          .filter(
            (row) =>
              (status === "all" || (row.status || "active") === status) &&
              (!search || `${row.name} ${row.email}`.toLowerCase().includes(search.toLowerCase())),
          )
          .map((row) => (
            <li key={row.user_id} className="rounded-2xl bg-paper-2 p-4 shadow-border">
              <p className="font-display text-xl uppercase">{row.name}</p>
              <p className="text-sm text-muted">
                {row.email} · {row.role}
                {row.instructor ? " · Instructor" : ""} · {row.status || "active"}
              </p>
              {assignments[row.email.toLowerCase()] && (
                <p className="mt-1 text-sm">Teams: {assignments[row.email.toLowerCase()]}</p>
              )}
              {row.assignments && <p className="mt-1 text-sm">Services: {row.assignments}</p>}
              {row.player_name && <p className="mt-1 text-sm">Player: {row.player_name}</p>}
              {row.status === "invited" && (
                <p className="mt-2 text-sm">
                  Pending invitation. Sign in with this email at /invitations
                  {row.expires_at ? ` before ${new Date(row.expires_at).toLocaleDateString()}` : ""}
                  .
                </p>
              )}
              {row.status === "invited" && row.user_id !== `invite:${invitationId}` && (
                <InvitationDelivery id={row.user_id.slice("invite:".length)} />
              )}
              {row.status !== "invited" && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {row.status !== "inactive" && (
                    <Button type="button" size="sm" onClick={() => setPersonId(row.user_id)}>
                      Edit Person
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outlineDark"
                    size="sm"
                    onClick={() =>
                      setEditing({
                        userId: row.user_id,
                        name: row.name,
                        email: row.email,
                        role: row.role,
                        playerName: row.player_name,
                        password: "",
                        owner: row.owner,
                      })
                    }
                  >
                    Account Settings
                  </Button>
                  {row.status === "inactive" && (
                    <p role="status">
                      Already inactive. Sign-in is blocked; saved evaluations and financial records
                      remain.
                    </p>
                  )}
                  {row.owner || row.status === "inactive" ? null : (
                    <details>
                      <summary className="min-h-11 cursor-pointer px-3 py-2 text-sm">
                        Deactivate account
                      </summary>
                      <p className="max-w-sm text-sm">
                        Deactivation blocks sign-in, ends active sessions, and disables staff
                        access. Saved records remain.
                      </p>
                      <ArmConfirm
                        label="Deactivate"
                        armedLabel="Confirm Deactivation"
                        onConfirm={async () => {
                          try {
                            const reason = window.prompt(
                              "Reason for deactivating this account (at least 10 characters):",
                            );
                            if (
                              !reason ||
                              !window.confirm(
                                `Deactivate ${row.name} (${row.email}), ID ${row.user_id}? Sign-in and sessions will end. Evaluations, payments and historical records remain.`,
                              )
                            )
                              return;
                            await deleteAccount({
                              data: {
                                userId: row.user_id,
                                confirmedName: row.name,
                                confirmedEmail: row.email,
                                reason,
                                confirm: true,
                              },
                            });
                            await refresh();
                          } catch (e) {
                            setError(e instanceof Error ? e.message : "Could not deactivate user.");
                          }
                        }}
                      />
                    </details>
                  )}
                </div>
              )}
            </li>
          ))}
      </ul>
    </section>
  );
}
