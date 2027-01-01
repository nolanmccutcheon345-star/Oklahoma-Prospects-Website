# Prospects Journal: scoped editorial automation — proposed release design

Status: proposed for exact-head review. This PR enables the organizational byline without changing approvals; it does NOT activate automatic publication, add credentials, grant access or change production data. The automated publishing path is the next implementation phase, requiring a tested separate change and explicit release approval.

## Purpose

The editorial task writes and fact-checks two original articles per week with optimized original media, SEO and internal links. The initial 20-story roadmap is complete. Continue balanced baseball, softball, parent and player-development coverage using the existing Journal CMS and its public routes. The editorial team byline is an organizational author, not a fictitious human coach, a user account, or a reviewer.

## Current constraints observed

- `src/lib/journal/contracts.ts`: article documents contain author, reviewer, checked sources, media, athlete IDs, rights and human verification flags.
- `editorial.server.ts`: reference validation, row locks, optimistic revision checks, existing role scopes, human exact-revision approval and authenticated publication. `publishScheduledFor` only publishes an already approved revision.
- `public.server.ts`, article routes and media/sitemap checks use current snapshots and enforce privacy. Existing `0102_prospects_journal` audit and consent controls must remain.
- Do not use a staff byline for agent-written material without permission or set the human fact-check field automatically.

## Proposed phase 2: separate machine-verified evergreen lane

1. Define a narrow editorial-only principal and separately revocable capability for creating/editing its own new drafts, uploading its own approved-format original images, and requesting vetted publication. No general admin, booking, payments, people/roster, consent, staff, grants, other editorial drafts, existing publication changes, features, or other service privileges. Use a supported authenticated integration with managed secret handling; never persist secrets in articles, logs, GitHub or prompts. Access and enablement are off by default and require separate explicit owner activation after preview.
2. Separate machine verification from the human fact-check/approval semantics. Record validation results, current source titles/URLs/access dates and bounded evidence summaries, media provenance and text/image rights, risk classification and exact immutable revision/hash, timestamps and system principal in append-only audit. Never create a fake human reviewer/account or check the human attestation. Preserve all existing human controls and review pathways.
3. Require server-side allowlisting of routine, timeless general educational content and the organization byline. Deny by default: any real person or minor depiction/identity, athlete IDs, team/coach/event-linked records, quotes/testimonials, current results/news, unverified organization-specific facts, financial/medical/injury/sensitive or individualized prescribing, private records, rights uncertainty, or missing sources. Implement conservative content and media screening; if uncertain, route to human review. A client flag alone is not evidence. Machine verification cannot guarantee truth; sensitive topics always need human review.
4. Lock exact version at validation and publication; preserve unique slug/idempotency, current media ownership, sanitized blocks, source verification, canonical metadata and existing visibility/indexing controls. Use an atomic transaction for machine publication with explicit machine-approval audit provenance rather than repurposing human approval. Any change invalidates validation, and revoked grants/enablement are rechecked before publication. Never bypass the existing exact human approval path for restricted articles. Fail closed on missing evidence or errors.
5. Use existing editor, data model, scheduler and publication snapshot concepts. Reuse upload validation, article media and public handler. Include clear Front Office state (machine-validated vs human-reviewed), separate kill switch, audit history, and manual unpublish/rollback for authorized owners. No automatic updates/deletions to the 21 published launch stories.
6. A recurring run should create a draft and produce a verified live URL only after publication; on ambiguity, access failure or denial, leave it pending and ask for the specific review/access decision. Deduplicate by article/slug and existing run state. Each future article should meet original content and media standards, and balance baseball and softball.

## Implementation and release acceptance

- Tests prove the byline works on the editor, public article, author archive and Organization schema, with no fictitious or human reviewer credit.
- Phase 2 tests validate default-deny, unchanged old workflow, scoped actor only, no existing draft modification, no published mutation, mandatory evidence/rights, restricted article classification, fake/expired checks, invalid/foreign media, no human attestation fabrication, duplicate/retry behavior, concurrency, tampering, revocation, kill switch, canonical collision, audit and safe public projection.
- Negative tests for privacy and prohibited domains; exercise entirely on synthetic fixtures. No production customer data, payments, booking, teams, permission or consent changes to test.
- Use existing journal walkthrough, full required CI/typecheck/lint/build, test preview with one synthetic allowed article and multiple blocked articles, verify signed-out detail, media, sitemap/SEO, mobile/desktop then withdraw test content. Confirm no unrelated paths or regressions. The owner/maintainer reviews the exact commit and separately approves deployment and narrow service-principal activation. No merge, production deploy, or account grant until approvals are obtained.
- Record verified release receipt and first real evergreen publication URL; watch for duplicate drafts and report each publication outcome accurately.
