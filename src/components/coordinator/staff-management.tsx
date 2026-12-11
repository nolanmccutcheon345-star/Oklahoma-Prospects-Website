import { CoordinatorPrivacy } from "./privacy";
import { ExistingCoordinatorAccount } from "./existing-account";
import { CoordinatorRecovery } from "./recovery";
import { OwnerPlayerPublications } from "./player-publication";
import { TeamMessageReview, CommunicationArchive } from "./communications";
import { PublishedContentManagement } from "./content-drafts";
import { publishReviewedCoordinatorDraft } from "@/lib/coordinator/api";
import { RosterEligibilityReview } from "./roster-management";
import type { StaffActivityFilter } from "@/lib/coordinator/audit-contracts";
import { getCoordinatorTransferRecovery, recoverCoordinatorTransfer } from "@/lib/coordinator/api";
import { CoordinatorAccessReviews } from "./access-reviews";
import { useEffect, useState } from "react";
import { Button } from "../ui/button";
import {
  capabilities,
  recommendedPreset,
  programOperationsPreset,
  type AssignmentInput,
  type Capability,
  type Sport,
} from "@/lib/coordinator/contracts";
import {
  getStaffRoles,
  resetStaffCoordinatorAccess,
  saveStaffRole,
  getStaffActivity,
  getCoordinatorApprovals,
  decideCoordinatorApproval,
  savePublicLeadership,
  inviteStaffCoordinator,
  getCoordinatorInvitations,
  revokeStaffCoordinatorInvitation,
} from "@/lib/coordinator/api";
const field = "min-h-11 rounded border border-line bg-white p-2 text-ink";
export function StaffRoleManagement() {
  const [data, setData] = useState<Awaited<ReturnType<typeof getStaffRoles>>>();
  const [value, setValue] = useState<AssignmentInput>();
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const [tab, setTab] = useState("roles");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteSport, setInviteSport] = useState<Sport>("softball");
  const [invitations, setInvitations] =
    useState<Awaited<ReturnType<typeof getCoordinatorInvitations>>>();
  const [activity, setActivity] = useState<Awaited<ReturnType<typeof getStaffActivity>>>();
  const [queue, setQueue] = useState<Awaited<ReturnType<typeof getCoordinatorApprovals>>>();
  const [actorFilter, setActorFilter] = useState("");
  const [activityFilters, setActivityFilters] = useState({
    sport: "",
    teamId: "",
    after: "",
    before: "",
    action: "",
    targetId: "",
    result: "",
  });
  async function loadActivity(beforeId?: number) {
    const filters: StaffActivityFilter = {
      actor: actorFilter,
      ...(activityFilters.sport ? { sport: activityFilters.sport as Sport } : {}),
      ...(activityFilters.result
        ? { result: activityFilters.result as StaffActivityFilter["result"] }
        : {}),
      teamId: activityFilters.teamId,
      action: activityFilters.action,
      targetId: activityFilters.targetId,
      ...(activityFilters.after ? { after: new Date(activityFilters.after).toISOString() } : {}),
      ...(activityFilters.before ? { before: new Date(activityFilters.before).toISOString() } : {}),
      ...(beforeId ? { beforeId } : {}),
    };
    setActivity(await getStaffActivity({ data: filters }));
  }
  const [publicEnabled, setPublicEnabled] = useState(false),
    [publicTitles, setPublicTitles] = useState<("Baseball Coordinator" | "Softball Coordinator")[]>(
      [],
    ),
    [publicOrder, setPublicOrder] = useState(0);
  async function load() {
    const result = await getStaffRoles();
    setData(result);
    return result;
  }
  useEffect(() => {
    void load().catch((e) => setError(e.message));
  }, []);
  function choose(userId: string, sport: Sport, source = data) {
    if (!userId) {
      setValue(undefined);
      return;
    }
    if (!source?.accounts.some((a) => a.id === userId)) {
      setError(
        "Account identity is missing. Access changes are blocked until the identity is resolved.",
      );
      setValue(undefined);
      return;
    }
    const row = source?.assignments.find((a) => a.user_id === userId && a.sport === sport);
    setValue({
      userId,
      sport,
      revision: row?.revision || 0,
      status:
        row?.status === "suspended"
          ? "suspended"
          : row?.status === "removed"
            ? "removed"
            : "active",
      coverage: row?.coverage || "teams",
      teamIds: row?.team_ids || [],
      permissions: row?.permissions || [],
      confirm: true,
      independentRolesReviewed: false,
    });
    const pub = source?.leadership.find((l) => l.user_id === userId);
    setPublicEnabled(pub?.enabled || false);
    setPublicTitles(pub?.titles || []);
    setPublicOrder(pub?.display_order || 0);
  }
  async function run(work: () => Promise<unknown>, success: string) {
    setError("");
    setNotice("");
    setBusy(true);
    try {
      if ((await work()) === false) return;
      setNotice(success);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not complete the action.");
    } finally {
      setBusy(false);
    }
  }
  async function save(next = value) {
    if (!next) return;
    const userId = next.userId;
    const account = data?.accounts.find((a) => a.id === userId);
    if (!account) {
      setError("Account identity could not be verified. Reload before changing access.");
      return;
    }
    if (next.status === "removed") {
      const reason = window.prompt(
        "Reason for removing this coordinator role (at least 10 characters):",
      );
      if (!reason) return;
      next = { ...next, reason, confirmedName: account.name, confirmedEmail: account.email };
    }
    if (
      !window.confirm(
        `Save ${next.sport} coordinator access for ${account.name} (${account.email}), account ID ${account.id}? Account: ${account.account_status}. Status: ${next.status}. ${next.permissions.length} explicit permissions. Evaluations, payments and independent roles remain unchanged.`,
      )
    )
      return;
    await run(async () => {
      await saveStaffRole({ data: next });
      const updated = await load();
      choose(next.userId, next.sport, updated);
    }, "Permissions saved. Server access has been updated.");
  }
  if (!data)
    return (
      <section aria-label="Roles and permissions">
        <h2>Roles & Permissions</h2>
        <p role={error ? "alert" : "status"}>{error || "Loading authorized staff management…"}</p>
      </section>
    );
  const currentAssignments = data.assignments.filter((assignment) => assignment.status !== "removed");
  const activeAccounts = data.accounts.filter((account) => account.account_status === "active");
  const groups = [...new Set(Object.keys(capabilities).map((k) => k.split(".")[0]))];
  return (
    <section
      className="grid gap-4 rounded-xl border border-line bg-white p-4"
      aria-label="Staff Management"
    >
      <h2 className="text-2xl">Staff Management</h2>
      <p>
        Role identity, operational permissions, team scope, and public titles are configured
        separately.
      </p>
      <div className="flex flex-wrap gap-2">
        {[
          ["roles", "Roles & Permissions"],
          ["invitations", "Coordinator Invitations"],
          ["approvals", "Approval Queue"],
          ["player-publications", "Player Publications"],
          ["eligibility", "Roster Eligibility"],
          ["publications", "Published Updates"],
          ["communications", "Communication Review"],
          ["activity", "Staff Activity & Audit Center"],
          ["reviews", "Access Reviews"],
          ["recovery", "Recovery"],
          ["privacy", "Privacy & Audit Protection"],
        ].map(([key, label]) => (
          <Button
            key={key}
            variant={tab === key ? "primary" : "outlineDark"}
            onClick={() => {
              setTab(key);
              if (key === "invitations")
                void run(async () => setInvitations(await getCoordinatorInvitations()), "");
              if (key === "approvals")
                void run(async () => setQueue(await getCoordinatorApprovals()), "");
              if (key === "activity")
                void run(async () => setActivity(await getStaffActivity({ data: {} })), "");
            }}
          >
            {label}
          </Button>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-red-800">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {tab === "communications" && (
        <>
          <TeamMessageReview teams={data.teams} />
          <CommunicationArchive />
        </>
      )}
      {tab === "publications" && <PublishedContentManagement />}
      {tab === "eligibility" && <RosterEligibilityReview />}
      {tab === "invitations" && (
        <div className="grid gap-4">
          <ExistingCoordinatorAccount
            data={data}
            onManage={(userId, sport) => {
              choose(userId, sport);
              setError("");
              setNotice("");
              setTab("roles");
            }}
            onAssigned={async (userId, sport) => {
              const updated = await load();
              choose(userId, sport, updated);
              setError("");
              setNotice(
                "Coordinator role assigned with zero permissions and no team access. Select and save only the access you approve below.",
              );
              setTab("roles");
            }}
          />
          <h3 className="text-xl">Invite by email</h3>
          <p>
            Invitations expire after seven days. Acceptance adds only the coordinator role, with
            zero permissions and no team access. Review scope and permissions separately after
            acceptance. Existing staff with independent roles require review in Roles & Permissions.
          </p>
          <form
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                await inviteStaffCoordinator({ data: { email: inviteEmail, sport: inviteSport } });
                setInvitations(await getCoordinatorInvitations());
                setInviteEmail("");
              }, "Invitation saved. Ask the recipient to sign in with the invited verified email and open /invitations. No email has been sent and no operational permissions have been granted.");
            }}
          >
            <label className="grid gap-1">
              Invitation email
              <input
                type="email"
                required
                maxLength={254}
                className={field}
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
              />
            </label>
            <label className="grid gap-1">
              Invited coordinator role
              <select
                className={field}
                value={inviteSport}
                onChange={(e) => setInviteSport(e.target.value as Sport)}
              >
                <option value="softball">Softball Coordinator</option>
                <option value="baseball">Baseball Coordinator</option>
              </select>
            </label>
            <Button disabled={busy} type="submit">
              Create zero-permission invitation
            </Button>
          </form>
          {!invitations ? (
            <p role="status">Loading invitations…</p>
          ) : !invitations.length ? (
            <p>No pending coordinator invitations.</p>
          ) : (
            invitations.map((invite) => (
              <article key={invite.id} className="rounded border border-line p-3">
                <p>
                  {invite.email} ·{" "}
                  {invite.role === "softball_coordinator"
                    ? "Softball Coordinator"
                    : "Baseball Coordinator"}
                </p>
                <p>Expires {new Date(invite.expires_at).toLocaleDateString()}</p>
                <Button
                  disabled={busy}
                  variant="outlineDark"
                  onClick={() =>
                    void run(async () => {
                      await revokeStaffCoordinatorInvitation({ data: { id: invite.id } });
                      setInvitations(await getCoordinatorInvitations());
                    }, "Invitation revoked.")
                  }
                >
                  Revoke invitation
                </Button>
              </article>
            ))
          )}
        </div>
      )}
      {tab === "roles" && (
        <>
          <h3 className="text-xl">Coordinator permissions &amp; public profile</h3>
          <p>
            Choose an account below to see every permission and its public coordinator profile
            settings.
          </p>
          {currentAssignments.length > 0 && (
            <div className="grid gap-2" aria-label="Saved coordinator assignments">
              {currentAssignments.map((assignment) => (
                <Button
                  key={`${assignment.user_id}-${assignment.sport}`}
                  variant="outlineDark"
                  onClick={() => choose(assignment.user_id, assignment.sport)}
                >
                  {(() => {
                    const account = data.accounts.find((a) => a.id === assignment.user_id);
                    return account
                      ? `${account.name} · ${account.email} · ${account.account_status}`
                      : `Missing account identity (${assignment.user_id}); changes blocked`;
                  })()}
                  {" · "}
                  {assignment.sport} coordinator · {assignment.status} ·{" "}
                  {assignment.permissions.length} permissions
                </Button>
              ))}
            </div>
          )}
          <label className="grid gap-1">
            Verified staff account
            <select
              aria-label="Verified staff account"
              className={field}
              value={value?.userId || ""}
              onChange={(e) => choose(e.target.value, value?.sport || "softball")}
            >
              <option value="">Choose an account</option>
              {activeAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {a.email} · {a.account_status}
                </option>
              ))}
            </select>
          </label>
          <p className="text-sm">
            For a new person, have them create a normal account and verify their email. Do not
            assign coach or administrator access merely to invite a coordinator.
          </p>
          {value && (
            <>
              <p>
                Account: {data.accounts.find((a) => a.id === value.userId)?.name} ·{" "}
                {data.accounts.find((a) => a.id === value.userId)?.email} ·{" "}
                {data.accounts.find((a) => a.id === value.userId)?.account_status} · ID:{" "}
                {value.userId}
              </p>
              <details className="rounded border border-line p-3">
                <summary>Withdraw all coordinator access</summary>
                <p>
                  This suspends both sport assignments, clears all coordinator permissions and team
                  scopes, retires any old organization-wide grant, rejects pending approval requests
                  and cancels unsent coordinator notices. Financial restrictions and the base
                  account remain unchanged. Messages already accepted by an email provider cannot be
                  recalled.
                </p>
                <form
                  className="grid gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const reason = String(new FormData(e.currentTarget).get("resetReason") || "");
                    if (
                      !window.confirm(
                        `Withdraw all coordinator access for ${data.accounts.find((a) => a.id === value.userId)?.name} (${data.accounts.find((a) => a.id === value.userId)?.email}), ID ${value.userId}, in both sports?`,
                      )
                    )
                      return;
                    void run(async () => {
                      await resetStaffCoordinatorAccess({
                        data: {
                          userId: value.userId,
                          assignments: data.assignments
                            .filter((a) => a.user_id === value.userId)
                            .map((a) => ({ sport: a.sport, revision: a.revision })),
                          legacyRevision:
                            data.retiredAccess?.find((a) => a.user_id === value.userId)?.revision ||
                            0,
                          reason,
                          confirmed: true,
                        },
                      });
                      const updated = await load();
                      choose(value.userId, value.sport, updated);
                    }, "Coordinator access withdrawn. No operational permissions remain; financial restrictions are unchanged.");
                  }}
                >
                  <label className="grid gap-1">
                    Reason for withdrawing access
                    <textarea
                      name="resetReason"
                      required
                      minLength={10}
                      maxLength={500}
                      className={field}
                    />
                  </label>
                  <Button type="submit" disabled={busy}>
                    Withdraw all coordinator access
                  </Button>
                </form>
              </details>
              <label className="grid gap-1">
                Role / sport
                <select
                  className={field}
                  value={value.sport}
                  onChange={(e) => choose(value.userId, e.target.value as Sport)}
                >
                  <option value="softball">Softball Coordinator</option>
                  <option value="baseball">Baseball Coordinator</option>
                </select>
              </label>
              <p className="font-semibold">
                {value.revision
                  ? `Saved assignment · ${value.status} · ${value.permissions.length} selected permissions`
                  : "New assignment · zero permissions"}
              </p>
              <nav aria-label="Coordinator settings" className="flex flex-wrap gap-3">
                <a className="underline min-h-11" href="#coordinator-permission-options">
                  Individual permissions
                </a>
                <a className="underline min-h-11" href="#coordinator-public-profile">
                  Public coaches-page profile
                </a>
              </nav>
              <label htmlFor="coordinator-coverage" className="grid gap-1">
                Coverage
                <select
                  className={field}
                  id="coordinator-coverage"
                  aria-label="Coverage"
                  value={value.coverage}
                  onChange={(e) =>
                    setValue({
                      ...value,
                      coverage: e.target.value as "teams" | "sport",
                      teamIds: [],
                    })
                  }
                >
                  <option value="teams">Only selected teams</option>
                  <option value="sport">All teams in this sport (including future teams)</option>
                </select>
              </label>
              {value.coverage === "teams" && (
                <fieldset className="grid gap-2">
                  <legend>Authorized teams</legend>
                  {data.teams
                    .filter((t) => t.sport === value.sport)
                    .map((t) => (
                      <label key={t.id} className="flex min-h-11 items-center gap-3">
                        <input
                          type="checkbox"
                          checked={value.teamIds.includes(t.id)}
                          onChange={(e) =>
                            setValue({
                              ...value,
                              teamIds: e.target.checked
                                ? [...value.teamIds, t.id]
                                : value.teamIds.filter((id) => id !== t.id),
                            })
                          }
                        />
                        {t.name}
                      </label>
                    ))}
                </fieldset>
              )}
              <details className="rounded border p-3">
                <summary className="min-h-11 cursor-pointer font-semibold">
                  Independent account roles — review before saving
                </summary>
                <p>
                  {data.accounts.find((a) => a.id === value.userId)?.role}{" "}
                  {data.accounts.find((a) => a.id === value.userId)?.instructor
                    ? "· Instructor"
                    : ""}
                </p>
                <p>
                  Existing coach, parent, instructor, and owner privileges remain independently
                  controlled. Legacy registration-reader access must be disabled before coordinator
                  activation.
                </p>
                <p>
                  {data.assignments
                    .find((a) => a.user_id === value.userId && a.sport === value.sport)
                    ?.independent_roles.join(", ") ||
                    "No previously reviewed independent staff roles."}
                </p>
                <label className="flex min-h-11 items-center gap-2">
                  <input
                    type="checkbox"
                    checked={value.independentRolesReviewed}
                    onChange={(e) =>
                      setValue({ ...value, independentRolesReviewed: e.target.checked })
                    }
                  />
                  I reviewed this account’s separate roles and team assignments.
                </label>
              </details>
              <section
                id="coordinator-permission-options"
                aria-label="Operational permission options"
                className="grid gap-3"
              >
                <h3 className="text-xl">Operational permissions</h3>
                <p>
                  Select individual permissions below, then save. Unchecked permissions remain
                  denied.
                </p>
                {!value.revision && (
                  <p>
                    Assign the role first with zero permissions. These options become editable after
                    assignment.
                  </p>
                )}
                <fieldset disabled={!value.revision || busy} className="grid gap-3">
                  <legend className="sr-only">Explicit coordinator permissions</legend>
                  <Button
                    type="button"
                    variant="outlineDark"
                    onClick={() =>
                      setValue({ ...value, permissions: [...programOperationsPreset] })
                    }
                  >
                    Select program operations — review before saving
                  </Button>
                  <p className="text-sm text-muted">
                    Selects available recruiting, historical registrations, parent contacts, team
                    messages, rosters, practices, cages, drafts, and nonfinancial reports for the
                    chosen sport and teams. Transfers, cancellations, and publishing remain subject
                    to owner review. Finances, private medical records, and account administration
                    are excluded. Review the selections below, then save to apply them.
                  </p>
                  <Button
                    type="button"
                    variant="outlineDark"
                    onClick={() => setValue({ ...value, permissions: [...recommendedPreset] })}
                  >
                    Select proposed starter permissions — review before saving
                  </Button>
                  {groups.map((group) => (
                    <details
                      open
                      key={`${value.userId}-${value.sport}-${group}`}
                      className="rounded border p-3"
                    >
                      <summary className="min-h-11 cursor-pointer font-semibold capitalize">
                        {group} ({value.permissions.filter((p) => p.startsWith(group + ".")).length}
                        )
                      </summary>
                      <fieldset>
                        {Object.entries(capabilities)
                          .filter(([key]) => key.startsWith(group + "."))
                          .map(([key, label]) => (
                            <label key={key} className="flex min-h-11 items-center gap-3 py-2">
                              <input
                                type="checkbox"
                                checked={value.permissions.includes(key as Capability)}
                                onChange={(e) =>
                                  setValue({
                                    ...value,
                                    permissions: e.target.checked
                                      ? [...value.permissions, key as Capability]
                                      : value.permissions.filter((p) => p !== key),
                                  })
                                }
                              />
                              {label}
                            </label>
                          ))}
                      </fieldset>
                    </details>
                  ))}
                  <details className="rounded border p-3">
                    <summary className="min-h-11 cursor-pointer font-semibold">
                      View Effective Access (currently saved)
                    </summary>
                    <p>
                      Status:{" "}
                      {
                        data.assignments.find(
                          (a) => a.user_id === value.userId && a.sport === value.sport,
                        )?.status
                      }
                    </p>
                    <ul>
                      {data.assignments
                        .find((a) => a.user_id === value.userId && a.sport === value.sport)
                        ?.permissions.map((p) => (
                          <li key={p}>{capabilities[p]}</li>
                        ))}
                    </ul>
                    <p>Suspended and removed assignments grant no coordinator access.</p>
                  </details>
                </fieldset>
              </section>
              <p className="rounded bg-paper p-3">
                Financial access, medical documents, permission administration, permanent deletion,
                bulk exports, paid-booking overrides, and direct publication are never grantable
                here.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={
                    busy ||
                    value.status === "removed" ||
                    data.accounts.find((a) => a.id === value.userId)?.account_status !== "active"
                  }
                  onClick={() => void save()}
                >
                  {value.revision ? "Save Permissions" : "Assign Role With Zero Permissions"}
                </Button>
                {!!value.revision && (
                  <>
                    <Button
                      disabled={busy}
                      variant="outlineDark"
                      onClick={() => void save({ ...value, permissions: [] })}
                    >
                      Revoke All Coordinator Permissions
                    </Button>
                    <Button
                      disabled={
                        busy ||
                        value.status === "removed" ||
                        data.accounts.find((a) => a.id === value.userId)?.account_status !==
                          "active"
                      }
                      variant="outlineDark"
                      onClick={() =>
                        void save({
                          ...value,
                          status: value.status === "suspended" ? "active" : "suspended",
                        })
                      }
                    >
                      {value.status === "suspended" ? "Reactivate" : "Suspend"} Coordinator Access
                    </Button>
                    <Button
                      disabled={busy}
                      variant="outlineDark"
                      onClick={() => void save({ ...value, status: "removed", permissions: [] })}
                    >
                      Remove This Role
                    </Button>
                  </>
                )}
              </div>
              <details id="coordinator-public-profile" open className="rounded border p-3">
                <summary className="min-h-11 cursor-pointer font-semibold">
                  Public coordinator titles (independent of access)
                </summary>
                <p>
                  Saved visibility:{" "}
                  {data.leadership.find((l) => l.user_id === value.userId)?.enabled &&
                  data.leadership.find((l) => l.user_id === value.userId)?.titles.length
                    ? "Published coordinator title enabled"
                    : "Coordinator title hidden"}
                  .
                </p>
                <p>
                  To show this person on the Coaches page and its sport filter, enable the public
                  profile, select the matching coordinator title, and save public titles. Assigning
                  a role alone does not publish a profile or grant permissions.
                </p>
                <label className="flex min-h-11 items-center gap-2">
                  <input
                    type="checkbox"
                    checked={publicEnabled}
                    onChange={(e) => setPublicEnabled(e.target.checked)}
                  />
                  Show approved leadership profile publicly
                </label>
                {(["Baseball Coordinator", "Softball Coordinator"] as const).map((t) => (
                  <label key={t} className="flex min-h-11 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={publicTitles.includes(t)}
                      onChange={(e) =>
                        setPublicTitles(
                          e.target.checked
                            ? [...publicTitles, t]
                            : publicTitles.filter((x) => x !== t),
                        )
                      }
                    />
                    {t}
                  </label>
                ))}
                <label className="grid gap-1">
                  Display order
                  <input
                    className={field}
                    type="number"
                    min="0"
                    max="10000"
                    value={publicOrder}
                    onChange={(e) => setPublicOrder(Number(e.target.value))}
                  />
                </label>
                <p>
                  Name, photograph, biography, and coaching affiliations use the existing shared
                  profile editor below.
                </p>
                <Button
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await savePublicLeadership({
                        data: {
                          userId: value.userId,
                          revision:
                            data.leadership.find((l) => l.user_id === value.userId)?.revision || 0,
                          enabled: publicEnabled,
                          titles: publicTitles,
                          order: publicOrder,
                        },
                      });
                      await load();
                    }, "Public leadership settings saved. Operational access was not changed.")
                  }
                >
                  Save Public Titles
                </Button>
              </details>
            </>
          )}
        </>
      )}
      {tab === "reviews" && <CoordinatorAccessReviews />}
      {tab === "activity" && (
        <>
          <label className="grid gap-1">
            Staff member
            <select
              className={field}
              value={actorFilter}
              onChange={(e) => setActorFilter(e.target.value)}
            >
              <option value="">All staff</option>
              {data.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              Sport
              <select
                className={field}
                value={activityFilters.sport}
                onChange={(e) => setActivityFilters({ ...activityFilters, sport: e.target.value })}
              >
                <option value="">All sports</option>
                <option value="baseball">Baseball</option>
                <option value="softball">Softball</option>
              </select>
            </label>
            <label>
              Result
              <select
                className={field}
                value={activityFilters.result}
                onChange={(e) => setActivityFilters({ ...activityFilters, result: e.target.value })}
              >
                <option value="">All results</option>
                {["allowed", "denied", "conflict"].map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </label>
            {(
              [
                ["teamId", "Team ID"],
                ["targetId", "Affected record ID"],
                ["action", "Exact action type"],
                ["after", "From (local time)"],
                ["before", "Through (local time)"],
              ] as const
            ).map(([key, label]) => (
              <label key={key}>
                {label}
                <input
                  className={field}
                  type={key === "after" || key === "before" ? "datetime-local" : "text"}
                  maxLength={200}
                  value={activityFilters[key]}
                  onChange={(e) =>
                    setActivityFilters({ ...activityFilters, [key]: e.target.value })
                  }
                />
              </label>
            ))}
          </div>
          <Button disabled={busy} onClick={() => void run(() => loadActivity(), "")}>
            Filter Activity / Permission History
          </Button>
          {activity?.alerts.map((a) => (
            <p role="status" key={a.actor_id}>
              {a.denials} denied actions in {activity.denialWindowHours} hours for {a.actor_id}.
              Review context before treating this as an incident.
            </p>
          ))}
          {activity?.riskAlerts.map((a) => (
            <p role="status" key={a.id}>
              {a.priority}: {a.code} — {a.observed_count} observations in {a.window_hours} hours
              {a.actor_id ? ` for ${a.actor_id}` : ""}. Review the related activity; this is not a
              confirmed incident.
            </p>
          ))}
          <div className="overflow-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Actor</th>
                  <th>Action</th>
                  <th>Result</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {activity?.events.map((e) => (
                  <tr key={e.id} className="border-t">
                    <td>{new Date(e.created_at).toLocaleString()}</td>
                    <td>{data.accounts.find((a) => a.id === e.actor_id)?.name || e.actor_id}</td>
                    <td>{e.action}</td>
                    <td>{e.result}</td>
                    <td>
                      <details>
                        <summary className="min-h-11">Review</summary>
                        <p>
                          Sport: {e.sport || "Not recorded"} · Team: {e.team_id || "Not recorded"} ·
                          Target: {e.target_id}
                        </p>
                        <p>Request: {e.correlation_id}</p>
                        <pre className="max-w-sm whitespace-pre-wrap">
                          {JSON.stringify(e.actor_roles, null, 2)}
                        </pre>
                        <pre className="max-w-sm whitespace-pre-wrap">{e.details}</pre>
                      </details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {activity?.nextBeforeId && (
            <Button
              disabled={busy}
              onClick={() => void run(() => loadActivity(activity.nextBeforeId!), "")}
            >
              Older matching activity
            </Button>
          )}
          {activity && (
            <details>
              <summary>Other recorded staff activity (up to 200)</summary>
              <p>Metadata only. Financial, medical and private narrative payloads are excluded.</p>
              {activity.otherActivity.map((e) => (
                <p key={e.id}>
                  {new Date(e.created_at).toLocaleString()} · {e.actor_id} · {e.action} ·{" "}
                  {e.target_table} · {e.target_id}
                </p>
              ))}
            </details>
          )}
        </>
      )}
      {tab === "privacy" && <CoordinatorPrivacy />}
      {tab === "recovery" && <CoordinatorRecovery />}
      {tab === "player-publications" && <OwnerPlayerPublications />}
      {tab === "approvals" && (
        <>
          {queue?.length === 0 && <p>No approval requests.</p>}
          {queue?.map((a) => (
            <article className="grid gap-2 rounded border p-3" key={a.id}>
              <h3 className="text-xl">
                {a.kind} · {a.status}
              </h3>
              <p>
                {a.name} · {a.sport} · {new Date(a.created_at).toLocaleString()}
              </p>
              <p>{a.reason}</p>
              {a.title && (
                <>
                  <strong>{a.title}</strong>
                  <p className="whitespace-pre-wrap">{a.body}</p>
                </>
              )}
              <p>Target: {a.target_id}</p>
              {["tryout-change", "program-change", "communication"].includes(a.kind) && (
                <details>
                  <summary>Review proposed change</summary>
                  <pre className="whitespace-pre-wrap break-words text-sm">
                    {JSON.stringify(a.proposal, null, 2)}
                  </pre>
                </details>
              )}
              <p>Team: {a.team_id || "Authorized sport scope"}</p>
              {["roster-publication", "photo-publication"].includes(a.kind) && (
                <div className="rounded border p-3">
                  <p>
                    Review the exact player information for public display. Current guardian consent
                    and the requesting coordinator’s scope are rechecked when approved.
                  </p>
                  <pre className="whitespace-pre-wrap break-words">
                    {JSON.stringify(
                      { name: a.proposal.display?.name, number: a.proposal.display?.number },
                      null,
                      2,
                    )}
                  </pre>
                  {a.kind === "photo-publication" && a.proposal.display?.photo && (
                    <img
                      className="max-h-64 max-w-full object-contain"
                      src={a.proposal.display.photo}
                      alt="Player photo proposed for publication"
                      referrerPolicy="no-referrer"
                    />
                  )}
                </div>
              )}
              {a.proposal.destinationTeamId && (
                <p>Proposed destination: {a.proposal.destinationTeamId}</p>
              )}
              {a.proposal.sessions && (
                <p>
                  Cancellation covers {a.proposal.sessions.length} recorded sessions. Changed
                  sessions require a fresh review.
                </p>
              )}
              <p className="text-sm">
                {a.kind === "roster-publication" || a.kind === "photo-publication"
                  ? "Approval permits only this exact consented identity or photo. Current guardian relationship, consent, source data and requester scope are rechecked. Withdrawal and later changes fail closed."
                  : a.kind === "communication"
                    ? "Approval queues the exact program notice for confirmed recipients. Dispatch rechecks permission and current recipients."
                    : a.kind === "transfer"
                      ? "Approval executes this transfer atomically after rechecking current access, roster revision, eligibility and financial protections. A conflict leaves the request pending and changes no records."
                      : a.kind === "program-change"
                        ? "Approval applies the exact camp or clinic proposal after rechecking requester access, current revisions and shared reservations. Paid or conflicting bookings remain protected."
                        : a.kind === "tryout-change"
                          ? "Approval applies the exact requested tryout schedule and publication state, rechecks current access and shared reservations, and queues family notices atomically. Conflicts leave this request pending."
                          : a.kind === "content"
                            ? "Approval does not publish. After review, an authorized owner can publish general program information here. Player identities and photos require their separate consent workflow."
                            : a.proposal.system === "program"
                              ? "Approval archives this camp or clinic, cancels future sessions and releases unpaid reservations atomically. Protected or paid reservations remain blocked."
                              : "Approval cancels the practice and releases its linked unpaid cage reservation atomically."}
              </p>
              {a.kind === "content" && a.status === "approved" && (
                <Button
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      if (
                        !window.confirm(
                          "Publish this approved general program update? Confirm it contains no identifying player details, athlete photographs, private family information, medical or financial data. Player publication requires its separate consent workflow.",
                        )
                      )
                        return false;
                      const reason = window.prompt(
                        "Reason for publishing this reviewed program update (at least 10 characters):",
                      );
                      if (!reason) return false;
                      await publishReviewedCoordinatorDraft({
                        data: {
                          draftId: a.target_id,
                          revision: (a.proposal.revision || 0) + 1,
                          approvalRevision: a.revision,
                          confirm: true,
                          generalProgramContentOnly: true,
                          reason,
                        },
                      });
                    }, "Publication action completed. Review Published Updates for current visibility.")
                  }
                >
                  Publish Approved General Update
                </Button>
              )}
              {a.kind === "transfer" &&
                a.status === "approved" &&
                (a.proposal.recovered ? (
                  <p>Transfer recovered to its original team.</p>
                ) : (
                  <Button
                    disabled={busy}
                    variant="outlineDark"
                    onClick={() =>
                      void run(async () => {
                        const preview = await getCoordinatorTransferRecovery({ data: a.id });
                        const reason = window.prompt(
                          "Reason for restoring this athlete to the original team (at least 10 characters):",
                        );
                        if (
                          !reason ||
                          !window.confirm(
                            `Restore athlete ${preview.playerId} from ${preview.fromTeamId} to ${preview.toTeamId}? Current eligibility and financial protections will be rechecked.`,
                          )
                        )
                          return;
                        await recoverCoordinatorTransfer({
                          data: {
                            approvalId: a.id,
                            approvalRevision: preview.approvalRevision,
                            rosterRevision: preview.rosterRevision,
                            reason,
                            confirm: true,
                          },
                        });
                        setQueue(await getCoordinatorApprovals());
                      }, "Recovery request processed. Review the transfer status.")
                    }
                  >
                    Recover transfer to original team
                  </Button>
                ))}
              {a.status === "pending" && (
                <div className="flex gap-2">
                  {(["approved", "rejected"] as const).map((decision) => (
                    <Button
                      key={decision}
                      disabled={busy}
                      variant="outlineDark"
                      onClick={() => {
                        const reason = window.prompt("Record the reason for this decision:");
                        if (
                          !reason ||
                          !window.confirm(
                            `${decision === "approved" ? "Approve" : "Reject"} this request?`,
                          )
                        )
                          return;
                        void run(async () => {
                          await decideCoordinatorApproval({
                            data: {
                              id: a.id,
                              revision: a.revision,
                              decision,
                              reason,
                              confirm: true,
                            },
                          });
                          setQueue(await getCoordinatorApprovals());
                        }, "Decision recorded.");
                      }}
                    >
                      {decision === "approved" ? "Approve" : "Reject"}
                    </Button>
                  ))}
                </div>
              )}
            </article>
          ))}
        </>
      )}
    </section>
  );
}
