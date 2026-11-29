# Our Lady of Visitation Church Event Portal

A Next.js application for the Special Spiritual Gathering: public registration, unique QR passes, volunteer check-in, and administrator reporting.

## What is included

- Public event site and registration form with mobile normalization, honeypot protection, required Cloudflare Turnstile, and database-backed rate limiting.
- Atomic PostgreSQL registration. The current event row is locked before checking capacity, mobile uniqueness, and incrementing the registration sequence.
- Random 256-bit QR tokens. Only a SHA-256 token hash is stored in PostgreSQL; attendee data is never embedded in the QR payload.
- Digital ticket page with a downloadable PDF pass.
- Supabase Auth staff login with HTTP-only, same-site cookies and admin/volunteer roles.
- Camera scanner for phones and laptops. The server verifies every QR; it never approves a scan while offline.
- Atomic check-in by event-local date, with a unique `(registration_id, event_date)` constraint and a row lock to prevent duplicate entries.
- Admin dashboard, registration search and management, manual registration, CSV exports, attendance reports, duplicate-scan history, shared volunteer account setup, and event settings.
- Row-level security, least-privilege grants, rate limits, and audit records for administrative changes.
- Parish management with generated `OLVC-PAR-NNN` codes, one coordinator assignment per parish, parish-scoped coordinator pages, registration assistance and parish attendance reports.
- Individual parish-based registrations with selected event dates, a one-person capacity count, versioned event rules and recorded attendee agreement.
- Public registration uses Cloudflare Turnstile and rate limits. Phone and attendee email verification/collection are paused; mobile numbers are still validated and checked for duplicates.
- Cancellation records with a reason and administrator audit entry. Cancellation revokes the pass and releases the active capacity slot; a later registration receives a new ID and QR token.

## Requirements

- Node.js 20.9 or later (Node 24 was used for local verification).
- A Supabase project with PostgreSQL and Supabase Auth.
- A public HTTPS origin for camera access in production.

## Local setup

1. Install packages and create a local environment file:

   ```powershell
   npm install
   Copy-Item .env.example .env.local
   ```

2. In Supabase, open **SQL Editor** and run [`supabase/migrations/202611240001_initial.sql`](supabase/migrations/202611240001_initial.sql), [`supabase/migrations/202611240002_admin_mfa_hardening.sql`](supabase/migrations/202611240002_admin_mfa_hardening.sql), [`supabase/migrations/202611250001_parish_registration.sql`](supabase/migrations/202611250001_parish_registration.sql), [`supabase/migrations/202611250002_disable_admin_mfa.sql`](supabase/migrations/202611250002_disable_admin_mfa.sql), [`supabase/migrations/202611250003_pause_registration_otp_email.sql`](supabase/migrations/202611250003_pause_registration_otp_email.sql), [`supabase/migrations/202611260001_audit_fixes.sql`](supabase/migrations/202611260001_audit_fixes.sql), then [`supabase/migrations/202611290001_shared_volunteer_and_event_guards.sql`](supabase/migrations/202611290001_shared_volunteer_and_event_guards.sql). The parish migration preserves existing records while adding parish assignments, selected dates, event-rule versions, coordinator access policies, cancellation data and reporting functions. The next two migrations disable administrator MFA and pause attendee OTP/email collection, followed by fixes to parish statistics, rule validation, and OTP-proof constraints. The seventh migration restricts directory columns, guards event capacity and dates, and enables the shared scanner account.

3. Fill in `.env.local` with the Supabase project URL, publishable/anon key, and server-only service-role key. Never prefix the service-role key with `NEXT_PUBLIC_`.

4. Start the app:

   ```powershell
   npm run dev
   ```

   Visit `http://localhost:3000`. Until Supabase is configured, public pages render, but registration and staff data operations report that setup is incomplete.

## Create the first administrator

1. In Supabase **Authentication → Users**, create an administrator user with a known email and password.
2. Copy that auth user’s UUID and insert the profile in the Supabase SQL Editor:

   ```sql
   insert into public.profiles (id, full_name, email, role, active)
   values ('AUTH-USER-UUID', 'Event Administrator', 'admin@example.org', 'admin', true);
   ```

3. Sign in at `/admin/login`. Administrators can proceed directly to the dashboard; volunteers can proceed to the scanner.
4. Open **Event settings** and set the visiting priest details, venue, public description, contact details, logo URL, exact month/year for the 22nd–24th, and any optional registration fields. The database requires the dates to be the 22nd through the 24th of one month. Keep registration closed until the event details and bot protection are ready.
5. Open **Parishes** to enter the parish names, assign coordinator accounts and activate them. The requirements did not include the 11 official parish names, so the migration does not create placeholder parish records. Existing free-text parish values are linked when their name matches a parish you add.
6. Open **Event rules** to review and publish the initial rules. Public registration currently uses Turnstile without phone or attendee email verification.

In **Volunteers**, choose a dedicated team email and password, then select **Create shared account**. Give the entry team those credentials and the staff login path `/admin/login`. Each device can enter its scanner station and sign out independently. Check-ins identify the shared account and the station entered on the device. For simultaneous sessions, leave Supabase Auth’s single-session-per-user setting off.

The shared account can be deactivated or reactivated in **Volunteers**. Earlier individual volunteer profiles retain their check-in history and eligibility for parish assignment. Scanner access now requires the shared account or an active administrator. Parish coordinators use individual accounts. To add a new coordinator, create a Supabase Auth user with a password, add a profile using the administrator SQL example above with role `volunteer`, then assign that person in **Parishes**.

## Environment variables

See [`.env.example`](.env.example). Required values for database-backed operations:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (or the legacy anon key variable)
- `SUPABASE_SERVICE_ROLE_KEY` (server only)
- `RATE_LIMIT_SECRET` (a separate random secret is recommended)

Additional protection:

- `NEXT_PUBLIC_TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`: both are required before registration can be opened. Without them, the public registration form stays unavailable. Turnstile and database rate limits provide bot protection while OTP is paused.

## Testing and verification

```powershell
npm run lint
npm run typecheck
npm test
npm run build
```

The regular test suite covers phone normalization, registration validation, QR token generation/hash/payload handling, and event date formatting. `tests/registration-concurrency.integration.test.ts` exercises real concurrent capacity enforcement, parish ID generation and scope, duplicate rejection and override, selected days, cancellation, QR revocation, and re-registration. It is skipped unless all of these are set:

- `SUPABASE_TEST_URL`
- `SUPABASE_TEST_SERVICE_ROLE_KEY`
- `OLVC_TEST_DB_CONFIRM=discardable-event-database`

Use a disposable Supabase project that has the migration applied. The integration test briefly switches the current event to a temporary 2-place test event, submits concurrent requests, then removes test rows and restores the prior event. Never point these test variables at production.

Camera scanning must be tested on HTTPS (or localhost) with a real camera and browser permissions. Database integration, Turnstile verification, and live camera behavior require the corresponding external services and have not been verified in an unconfigured workspace.

## Deploy to Vercel

1. Push the project to a Git provider and import it in Vercel.
2. Add all required environment variables to the Vercel project. Keep `SUPABASE_SERVICE_ROLE_KEY`, `RATE_LIMIT_SECRET`, and Turnstile secret server-only.
3. Add the public domain to Supabase Auth’s allowed site and redirect URLs, and to the Turnstile widget used for registrations.
4. Apply all seven Supabase migrations before opening registrations. Create the actual parish records and assign coordinators in the admin portal.
5. Create or verify the initial admin profile, configure the event, and test registration, ticket PDF, volunteer check-in, cancellation, and exports with test accounts.
6. Keep registration closed until capacity and date settings have been reviewed.

## Security and operations

- Keep attendee tables inaccessible to anonymous users. The public availability function returns aggregate counts only.
- Keep the service-role key out of browser code, logs, and source control. The application uses it only in server routes after role checks.
- Rate-limit buckets are pruned periodically by the database rate-limit function.
- The scanner denies entry when verification cannot reach Supabase. There is no offline approval mode.
- Use Supabase automated backups and point-in-time recovery where available. Export registrations and attendance reports before and after the event, and periodically test restoring a backup to a separate project.
- QR passes are bearer credentials. Attendees should keep them private. An administrator can revoke a pass. Pass recovery is paused, so guests should download and save their QR pass and contact the parish office if it is lost.

## Project layout

- `src/app`: App Router pages and server API routes.
- `src/components`: public, registration, ticket, scanner, and admin UI.
- `src/lib`: Supabase clients, authentication, validation, QR, request security, and shared utilities.
- `supabase/migrations`: PostgreSQL schema, functions, access rules, and seed event configuration.
- `tests`: domain and opt-in Supabase integration tests.
