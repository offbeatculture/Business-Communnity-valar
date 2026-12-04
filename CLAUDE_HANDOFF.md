# Claude handoff — Lifinity Membership portal

> **For the next Claude session:** read this whole file before doing anything. It is the full context of the previous long chat (Nov–Dec 2026): what the project is, how the owner works, every change made and why, the current state, and what is still open.
> Start a new chat in this folder and say: **"Read CLAUDE_HANDOFF.md and continue from there."**
> Last updated: 4 Dec 2026. Contains no secrets — keys live only in `.env` / Vercel.

---

## 1. What this project is

- **Product:** Lifinity Membership — Dr. Valarmathi Srinivasan's breathwork community portal (a brand of Offbeat Culture Private Limited).
- **Live URL:** `https://community.valarmathisrinivasan.in`
- **Repo:** https://github.com/offbeatculture/Business-Communnity-valar
- **Working branch:** `feat/karma-recode` (PR base would be `main`). **All work below is pushed to this branch.**
- **Deploys:** Vercel builds a preview on every push. **The owner promotes to production manually** — nothing is live until promoted.
- **Who uses it:**
  - **Lifinity members** (₹999 or ₹1,499/month): recordings library, live sessions, community, practice tracking, Panchakosha / Mano Mitra tools, support.
  - **Karma Recode** buyers (₹1L programme, 1 year): Lifinity + a private Karma Recode tab.
  - **Single-course buyers** (new, Dec 2026): only the course folders an admin grants them, under "My Courses".
  - **Team:** admins, recording admins, staff — admin console at `/admin`.

## 2. Stack

- Next.js 16.1.6 (App Router), React 19, TypeScript, Tailwind v4, shadcn UI (Button sizes incl. `xs`, `sm`, `icon-xs`, `icon-sm`), lucide icons, recharts, sonner toasts, zod v4.
- **Supabase** (project ref `uwrgmldmyfyqztenhzqj`): auth, Postgres + RLS, storage (private `resources` bucket). Service-role client `lib/supabase/admin.ts` bypasses RLS.
- **Razorpay** (subscriptions for signups; one-time orders for renewals), **AWS SES** email (from `noreply@askvalarrmathi.com`), YouTube for videos.
- `middleware.ts`: auth → password-set → admin role → profile setup (name/phone/city) → **access gate** (see §7).

## 3. How the owner works — follow these

- Says **"push it"** after each change → commit + `git push origin feat/karma-recode`. **Never push unless asked.** Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Wants a short plan (POA) before anything risky; one step at a time; plain-language answers with tables.
- **Never print secrets.** Owner edits `.env` and Vercel env vars themselves.
- **Never email members or reset passwords without explicit approval each time.**
- **Runs SQL migrations manually** in the Supabase SQL editor — write the file in `supabase/migrations/`, then tell them to run it.
- Often asks "check the sheet" (Karma Recode bootcamps) and "check details for <email>" (member lookup).
- Don't write files with members' emails/phones into the repo (an attempt was blocked) — point to Admin → Members → Export CSV instead.

## 4. Dev / tooling notes

- **Local dev:** Turbopack crashes here ("Next.js package not found"). Run in a terminal tab:
  `npx next dev --webpack -p 3100`
  (The desktop app's built-in preview can't start it — macOS EPERM on the Desktop folder.) Logging in locally needs the owner to sign in themselves.
- Verify with `npx tsc --noEmit -p .` and `npx eslint <files>` (one pre-existing warning in middleware is fine).
- Lint rule `react-hooks/purity`: use `new Date().getTime()` instead of `Date.now()` in server components.
- **One-off DB/API scripts:** write to `node_modules/.cache/scripts/<name>.mts`, run
  `npx tsx --env-file=.env node_modules/.cache/scripts/<name>.mts`.
  Files importing `"server-only"` or `@/…` need a shim copy (strip `server-only`, inline `createClient` from `@supabase/supabase-js`, make `@/` imports relative). If the Bash classifier stalls on heredocs, write the script with the Write tool first.
  Existing helpers: `lookup1.mts <email>` (everything about one member), `gate2.mts` (simulate the access gate for all accounts), `autopay54.mts [ENV_PREFIX]` (check autopay subs against a Razorpay account), `expired2.mts` (expired members by group, counts only), `krres.mts` (attach Drive PDFs to bootcamp videos).

## 5. Data model

| Table / function | Notes |
|---|---|
| `profiles` | `id, user_id, full_name, phone, city, role (member/admin/recording_admin/staff), password_set`. `password_set=false` → /set-password. Missing name/phone/city → /setup. |
| `subscriptions` | `status, tier, expires_at, locked_price_paise, recurring_status, razorpay_subscription_id, razorpay_plan_id, plan_name`. **Access = `status='active'` AND `expires_at` in the future — any tier.** `tier` DB default is `'library'` (team-added members) = same membership. `status` is never flipped to expired automatically. |
| `karma_recode_members` | keyed by lower-case email, `expires_at`. RPC `can_view_karma_recode()` = live KR member or team. |
| `course_access` (**new**, migration `20261204_course_access.sql`) | `email, folder_id, expires_at (NULL = lifetime), notes`, unique (email, folder_id). RLS: own rows by `auth.jwt()->>'email'`. RPCs `course_grant_covers(folder_id)`, `has_course_access()`. |
| `content_folders` | `name, slug, parent_id, sort_order, is_karma_recode, cover_image_url`. |
| `video_summaries` | recordings (`folder_id, youtube_video_id, title, is_published, created_at`). Listed newest-first. RLS: KR folders only for KR/team, **or holders of a course grant on that folder**. |
| `video_resources` | files per video; `file_url` = path in private `resources` bucket; download via `/api/content/[id]/resource/[resourceId]`. |
| `onboarding_sessions` | checkout sessions for new signups. |
| `rzp_payments / rzp_subscriptions / rzp_plans / rzp_sync_state` | mirror of Razorpay via Admin → Billing → Sync now. **Still empty — never run.** |
| `live_events`, `support_queries`, `admin_actions` (audit log) | — |
| RPC `get_user_id_by_email(p_email)` | used by admin routes. |

## 6. Billing & Razorpay

- **Razorpay account switched to a NEW account (Nov 2026).** Vercel + local `.env` have the new `RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, NEXT_PUBLIC_RAZORPAY_KEY_ID, RAZORPAY_WEBHOOK_SECRET` (`RAZORPAY_ALLOWED_PLAN_IDS` optional). Verified: keys work, plans exist, a test subscription was created + cancelled (`sub_TzeaMfOtQXXibp`).
- **Plan IDs are in code**, `lib/billing/plan-ids.ts`: ₹1,499 → `plan_Tze4Y6anrWMA1D` (= `CHECKOUT_PLAN_ID`, new signups); ₹999 → `plan_Tze5ADCbb7BPKT`. Webhook default allow-list (`lib/billing/config.ts`) accepts both. (Checkout used to read the stale `RAZORPAY_PLAN_ID_MONTHLY` env → 500 "Failed to create subscription"; fixed.)
- **Webhook:** `https://community.valarmathisrinivasan.in/api/webhooks/razorpay`, events `payment.captured, subscription.activated, subscription.charged, subscription.cancelled, subscription.completed`.
- **Renewals** (Renew button on `/subscription`, and the `/renew` page) = one-time Razorpay order at the **member's own price**: `lib/billing/renewal-price.ts → getRenewalPricePaise()` (latest `locked_price_paise` if ₹999/₹1,499, else ₹1,499). `/renew` is a server page showing that price; same helper charges it.
- **⚠ Old-account problem:** existing autopay members' subscriptions are in the **old** Razorpay account. New keys can't see them (confirmed: 54/54 "not found"). Their renewals don't reach the portal unless the old account's webhook still points here.

## 7. Access gate (middleware.ts) — current behaviour

On any page except `/subscription, /profile, /setup, /renew, /community-support` (and `/api/*`), a signed-in person gets in if:
1. team role (admin / recording_admin / staff), or
2. a subscription with `status='active'` and `expires_at > now` (**any tier**), or
3. `can_view_karma_recode()` is true, or
4. **TEMPORARY autopay grace:** a subscription with `recurring_status='active'` and a `razorpay_subscription_id` (old-account members, §6).

Otherwise: if `has_course_access()` → only `/my-courses…` allowed (else redirected there); if not → redirected to **`/renew`** (their price + Renew button, no portal menu).

Layout (`app/(protected)/layout.tsx`) builds the menu with `memberNavFor({ karmaRecode, myCourses, coursesOnly })` (`lib/nav.ts`); course-only buyers see just **My Courses + My Profile** (sidebar, top-bar drawer and `MobileNav coursesOnly`). `lib/course-access.ts` has `getMyCourses()` and `hasLifinityAccess()` (same rule as the gate).

Last simulation (1 Dec): 97 live subs, 5 team, 53 autopay grace, **39 blocked** (really expired).

## 8. Single-course access (new feature, commit `9b7f614`)

- **Admin:** Admin → Members → **Course Access** (`/admin/members/courses`, `components/admin/CourseAccessManager.tsx`, API `app/api/admin/course-access/route.ts` GET/POST/PATCH/DELETE, admin-only, staff-blocked).
  - Grant: email + name + tick any folders + duration (Lifetime / 1 year / 6 months / 3 months / until a date) + note. Creates the account if missing (no email). Re-granting updates the end date.
  - List of buyers: change end date per course (clear = lifetime), remove a course, **Send login email** (uses `POST /api/admin/members/[profileId]/actions {action:"resend_login"}`, confirms first).
- **Member:** `/my-courses` (cards: name, video count, "Lifetime access"/"Access until …") and `/my-courses/[folderId]` (PlaylistPlayer with the folder + subfolder videos and their PDFs).
- Owner's decisions: duration set per person; any folder can be sold; account created at once but email only on click; Lifinity members get an extra "My Courses" tab.
- Known behaviour: an *expired* Lifinity member who owns a course lands on My Courses instead of /renew (can still renew from /subscription). Offered to change.
- **Status:** pushed. **Owner must run `supabase/migrations/20261204_course_access.sql`** in Supabase, then promote. Until the SQL runs, the admin page shows a "migration not run" error and everything else works as before. Offered to verify a test grant afterwards.

## 9. Karma Recode bootcamps

- Source: Ops Playbook Google Sheet, tab **"8 Bootcamps YT Links"** (sheet `12v0uyB5omtVg-uIMY-vk7HliQbORbVbdTC9RAZmMZl4`, gid `1565283394`, "anyone with link can view"). Columns: C Bootcamp, D Session, E YouTube link, F Resource (Drive PDF chips).
- `lib/kr-bootcamp-sync.ts → syncKarmaRecodeBootcamps()`: one KR folder per bootcamp (slug `kr-bootcamp-sheet-<n>`), adds each linked row once (dedupe by YouTube id), sheet order via fixed `created_at` anchor, fixes "Affrimation", retitles on change, never deletes; blank Bootcamp cell = bootcamp above.
- Triggered by **Admin → Karma Recode Content → Sync now** (`POST /api/cron/kr-bootcamps`). **No cron** (owner removed it). "Check the sheet" = run the sync via a shimmed copy of the lib, then report what was added.
- **Status:** all 8 bootcamps loaded — **75 videos** (Root 13, Sacral 12, Manipura 14, Anahata 13, Visudhi 9, Ajna 5, Sahasra 8, Spiritual Awakening 1); 0 waiting.
- **PDFs:** column F chips aren't in the CSV export — read them via the Google Sheets connector (`get_spreadsheet` with `chipRuns`), download `https://drive.usercontent.google.com/download?id=<id>&export=download&confirm=t`, upload to `resources` bucket `video-resources/<ts>-<name>`, insert a `video_resources` row on the same-row video. Done: Root Chakra Block 1–5. **Not done:** Visudhi Block 1 (235 MB — needs <50 MB version).
- Other KR folders: "Karma Recode Biweekly Calls", "KR Bootcamp 2 — Emotional Liberation".

## 10. Admin console (what exists)

- **Members** `/admin/members`: one table (`components/admin/MemberDirectory.tsx`, `lib/admin/member-directory.ts`): status cards as filters, plan/autopay/KR/login/role filters, sort, CSV export; row ⋯: view profile, extend access, send login link, Karma Recode, payments lookup, stop access, delete. APIs: `POST /api/admin/members/[id]/actions` (`extend_subscription`, `revoke_access`, `resend_login`), `PATCH /api/admin/members/[id]` (`remove_member`). Also Add Member, Karma Recode, **Course Access**, Temp Password.
- **Dashboard** `/admin/dashboard`: compact KPIs (today/week/month, IST), needs-attention list, revenue chart from `rzp_payments` (prompts "run Sync now" until synced).
- **Billing**: Reconciliation, Lookup, Webhooks, Checkouts, Health.
- **Content**: Recordings, Karma Recode Content (with bootcamp Sync now), Live Sessions.
- Footer on landing + login pages: "© {year} Offbeat Culture Private Limited… Dr. Valarmathi Srinivasan is a brand of Offbeat Culture Private Limited."
- Team: 3 admins (incl. josephpaul@offbeatculture.co.in and the team.lifinity Gmail), 3 recording admins — see Admin → Members, role filter.

## 11. Timeline of the previous chat (what was asked → what was done)

1. **KR password reset + bulk email** — owner asked to reset all KR members to a common password and email them. A POA was given, then owner said **"pause"**. Nothing was reset or sent. Still paused.
2. **KR content privacy** — confirmed non-KR people can't see KR recordings (RLS); fixed a file-download gap (`3bfae86`). Caveat: YouTube links can be shared outside.
3. **Admin Members table** rebuilt as one filterable table with row actions (`f90b1e4`).
4. Member lookups (4 emails, plans), **company footer** (`77128a4`), team accounts listed, **compact dashboard** (`d13e400`).
5. **Razorpay account change** — listed where key/secret/plan live; moved plan IDs into code (`0dbf3b8`); checkout 500 traced to stale `RAZORPAY_PLAN_ID_MONTHLY` → fixed (`fc85315`); webhook URL + events given.
6. Handoff note written; original `HANDOFF.md` (from commit ff12347) was accidentally overwritten, later **restored** — this file is now the handoff.
7. **Bootcamps from the Ops sheet** — built sync + folders (`81822fb`), owner then said no cron (`a87f3aa`); repeated "check now sheet" runs loaded all 8 bootcamps; blank-cell bug fixed (`39dedfc`); Root Chakra PDFs attached.
8. **Lakshmi Ravikumar** (chitraindica@…) — set to ₹999 (`locked_price_paise=99900`); found renewals always charged ₹1,499 → fixed (`538a40b`).
9. **Expired members could still log in** — the gate was never enforced. Analysis: 104 without access (54 autopay-on/old account, 23 cancelled, 26 one-time/manual, 1 no record). Enforced gate with temporary autopay grace (`b1e1c99`); owner wanted a proper renewal page → expired members go to `/renew` at their own price (`819e876`).
10. **naayyeem42@…** (Mohammed Abdul Nayeem Anser, paid until Nov 2027) couldn't get in — gate required `tier='membership'` but his row is `'library'` (DB default). 11 paid members affected → fixed (`271a7d8`).
11. **Single-course access** feature designed with owner's choices and built (`9b7f614`).

## 12. Commits on `feat/karma-recode` (newest first — all pushed)

| Commit | What |
|---|---|
| `9b7f614` | Single-course access (Course Access admin, My Courses, migration) |
| `271a7d8` | Gate: any tier counts (11 'library' members were locked out) |
| `819e876` | Expired members land on `/renew` at their own price |
| `b1e1c99` | Enforce subscription expiry gate (+ temporary autopay grace) |
| `538a40b` | Renewals charge member's locked price |
| `39dedfc` | Bootcamp sync: blank Bootcamp cell continues above |
| `a87f3aa` | Removed daily cron; Sync now button only |
| `81822fb` | Bootcamp sync from Ops sheet |
| `fc85315` | Checkout uses plan-ids.ts, not stale env var |
| `0dbf3b8` | New Razorpay plan IDs |
| `d13e400` | Compact admin dashboard |
| `77128a4` | Company footer |
| `f90b1e4` | Single Members table |
| `3bfae86` | Resource download respects KR visibility |

## 13. Open items / next steps (priority order)

1. **Run `supabase/migrations/20261204_course_access.sql`**, then promote the latest build (`9b7f614`). Then test: grant a course to a test email → sign in → should land on My Courses with only that course. Offer to verify the grant read-only.
2. **Confirm production is on the latest build** (includes the library-tier fix for 11 paid members and the renewal fixes).
3. **Old Razorpay account check:** owner to add `RAZORPAY_OLD_KEY_ID` / `RAZORPAY_OLD_KEY_SECRET` to local `.env` only → run `autopay54.mts RAZORPAY_OLD` (read-only) → find which ~53 autopay members still pay → extend their `expires_at` (with approval) → **remove the `autopayGrace` block** in `middleware.ts` and in `hasLifinityAccess()` (`lib/course-access.ts`). Also check the old account's webhook still points to the portal.
4. **Billing → Sync now** never run (rzp_* empty) — needed for dashboard revenue and autopay labels; only sees the new account.
5. **KR content decisions:** Manipura possible duplicates — "Block 4 – Digestive Issues" (yt `4C9Rbx01wTc` vs `vqkEdY0EhUM`), "Block 2 – Boundary Dissolution" (`6mC4UzifOKU` vs `mbMLW2NhisQ`); "Power Leakage – old Affirmation" (`7UD30WdyECg`) is published. Visudhi Block 1 PDF needs a smaller file. Title typos come from the sheet (fix there + Sync now).
6. **Members:** Lakshmi — ₹999, expired 18 Nov, never logged in; offered a login link (needs approval). ~39 really-expired members could be contacted.
7. **PAUSED, needs explicit approval:** KR password reset + bulk login email (POA → dry run → test email → owner runs reset → send).
8. Smaller: merge duplicate ₹999 plan labels ("Lifinity Membership" vs "Breathwork Community Membership"); `/renew` "Back" button just goes back (could be Sign out); course-owner-but-expired lands on My Courses not /renew (offered to change); bootcamp "Implementation Day 1" link + notes PDFs; untracked `components/landing/LandingHeader.tsx`; Next 16 wants `middleware.ts` renamed `proxy.ts` (warning only); the pre-existing weakness that `/api/content` isn't gated by subscription.
