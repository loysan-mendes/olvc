# Our Lady of Visitation Church Event Portal

A Next.js application for the Special Spiritual Gathering: public registration, unique QR passes, volunteer check-in, and administrator reporting.

## Staff access and database safeguards

Apply [the access migration](supabase/migrations/20261218163617_restrict_staff_and_data_access.sql) before deploying the sign-in changes. Keep `olvc_private` outside the exposed API schemas. The app checks the caller's current Supabase session, staff role, and account status. Admin access requires a verified TOTP factor and an AAL2 session.

Enable authenticator enrollment and verification in Supabase Auth. At the first admin sign-in, choose **Show setup QR code**, scan the private code with an authenticator app, then enter the six digits. Complete setup immediately with the owner present. Until the first factor is enrolled, anyone with the admin password could enroll one. For a lost device, the project owner must verify the administrator's identity, reset the affected factor and revoke sessions through Supabase Auth, then supervise re-enrollment.

Keep production database keys out of preview environments. Browser roles have no direct table writes. Server-side cancellations preserve history. Deletion of core records requires a separate privileged database operation. The optional disposable-project integration test uses privileged cleanup, so run it only on an isolated test instance with test teardown permissions, never by re-granting production access.

## What is included

- Public event site and registration form with mobile normalization, honeypot protection, required Cloudflare Turnstile, and database-backed rate limiting.
- Each submission registers one person with a separate QR pass and recovery link. A mobile number can have up to two confirmed attendees across online and staff registrations. Cancelling frees a place. Existing family passes remain valid and count towards the limit.
- Random 256-bit QR tokens. Only a SHA-256 token hash is stored in PostgreSQL; attendee data is never embedded in the QR payload.
- Digital ticket page with a downloadable PDF for each attendee. Attendees can reopen active passes on any device using their private link.
- Guests can opt in to saving multiple bookings on a personal device. Opening or removing a saved booking is a separate action on the pass recovery page.
- Supabase Auth staff login with HTTP-only, same-site cookies and admin/volunteer roles.
- Camera scanner for phones and laptops. The server verifies every QR; it never approves a scan while offline.
- If a scan times out, **Retry this scan** checks the original request. Starting a new scan still checks for an existing admission.
- Atomic check-in by event-local date, with a unique `(registration_id, event_date)` constraint and a row lock to prevent duplicate entries.
- Admin dashboard, registration search and management, manual registration, CSV exports, attendance reports, duplicate-scan history, shared volunteer account setup, and event settings.
- Row-level security, least-privilege grants, rate limits, and audit records for administrative changes.
- Parish management with generated `OLVC-PAR-NNN` codes, one coordinator assignment per parish, parish-scoped coordinator pages, registration assistance and parish attendance reports.
- Parish-based registrations with selected event dates, versioned event rules and recorded attendee agreement. The [Other parish migration](supabase/migrations/20261214104917_other_parish.sql) adds a shared **Other** option for unlisted parishes. Passes and exports show the name entered for each attendee. Staff can filter these registrations together under **Other**.
- Apply the [concurrent registration migration](supabase/migrations/20261214121412_concurrent_registration.sql) before deploying the updated API. Confirmed registrations claim one free place in the same transaction. Cancellations and deletions release it. Capacity edits rebuild the available places under the event lock. Numbers come from a PostgreSQL sequence and may have gaps.
- Shared networks allow 600 signup attempts and 1,800 private pass lookups per minute per IP. Each mobile number still allows eight verified attempts per 15 minutes and two confirmed registrations. After an uncertain response the form checks for a saved pass up to three times using its original private key. It never automatically resubmits a signup.
- Public registration uses Cloudflare Turnstile, rate limits, and a 10-digit Indian contact mobile number. Phone verification is paused. All attendee registrations require an email address for QR pass delivery.
- The [attendee and cancellation migration](supabase/migrations/20261214112734_attendee_duplicates_and_cancellation_count.sql) limits confirmed registrations to one per name and mobile number, ignoring case and extra whitespace. Two different names can still share a phone. Cancellation frees the name and returns the check-in count for staff review.
- Cancellation records with a reason and administrator audit entry. Cancellation revokes the pass and releases the active capacity slot; a later registration receives a new ID and QR token.

## Releasing the rescheduling update

Apply the [rescheduling migration](supabase/migrations/20261217124227_enable_event_rescheduling.sql) before deploying the web app. The new registration API calls `register_for_schedule`. The existing API can continue using `register_public_attendee` during deployment. Applying the migration itself does not reschedule the event.

After deployment, verify that the homepage and registration form show the same dates and times. If you change dates in **Admin → Event settings**, attendees keep their selected day numbers and QR tokens. Notify attendees separately to download updated passes. The first check-in locks dates.

## Pass delivery with Brevo

Apply [the pass email migration](supabase/migrations/20261214071253_optional_pass_email.sql) before enabling the feature. Set `BREVO_API_KEY`, `BREVO_SENDER_EMAIL` and `BREVO_SENDER_NAME` on the server. Use a verified sender and a restricted key with transactional email access. Set `PASS_SITE_ORIGIN` if the public site differs from https://olvc.vercel.app. Use a simulated mail transport in tests.

Public, admin and coordinator registrations require a valid email and configured Brevo credentials. After registration the server sends the pass and recovery link in the background. Attendees can download passes even if the email is delayed or fails. The admin registrations screen shows whether Brevo accepted the request, which does not confirm inbox delivery. Check Brevo’s transactional logs for bounces. **Resend pass** uses the original address and QR. Delivery is limited to six requests per address per hour.

The server encrypts the address and private link token together using a key derived from the Supabase service role key. Rotating that key makes old delivery records unreadable. Revoking, replacing or cancelling a pass deletes its delivery record. Existing recovery links continue to work until the pass is replaced or disabled.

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

2. In Supabase, open **SQL Editor** and run the files in [`supabase/migrations`](supabase/migrations) in filename order. The parish migration preserves existing records while adding parish assignments, selected dates, event-rule versions, coordinator access policies, cancellation data and reporting functions. The next two migrations disable administrator MFA and pause attendee OTP/email collection, followed by fixes to parish statistics, rule validation, and OTP-proof constraints. The seventh migration restricts directory columns, guards event capacity and dates, and enables the shared scanner account. The [family registration migration](supabase/migrations/20261205141930_family_registration_and_pass_reissue.sql) adds family bookings and admin pass replacement. The [booking limit migration](supabase/migrations/20261205151341_align_public_booking_limit.sql) updates databases that received the original booking function. Apply the [scanner retry migration](supabase/migrations/20261214060151_retry_safe_check_in.sql) before deploying the scanner changes. Apply [individual registration](supabase/migrations/20261214060234_individual_registration.sql), [attendee guidelines](supabase/migrations/20261214060239_attendee_guidelines.sql), and the latest [guidelines and schedule migration](supabase/migrations/20261216000001_guidelines_and_schedule.sql) together with the form. The guideline migrations publish new versions while preserving rules previously accepted by existing attendees.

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
4. Open **Event settings** and set the visiting priest details, venue, public description, contact details, logo URL, start date, and any optional registration fields. The end date is calculated automatically. Keep registration closed until the event details and bot protection are ready.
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

The regular test suite covers phone normalization, registration validation, QR token generation/hash/payload handling, and event date formatting. `tests/registration-concurrency.integration.test.ts` exercises real concurrent capacity enforcement, parish ID generation and scope, concurrent enforcement of the two-registration limit and rejection of staff overrides, selected days, cancellation, QR revocation, and re-registration. It is skipped unless all of these are set:

- `SUPABASE_TEST_URL`
- `SUPABASE_TEST_SERVICE_ROLE_KEY`
- `OLVC_TEST_DB_CONFIRM=discardable-event-database`

Use a disposable Supabase project that has the migration applied. The integration test briefly switches the current event to a temporary 2-place test event, submits concurrent requests, then removes test rows and restores the prior event. Never point these test variables at production.

Camera scanning must be tested on HTTPS (or localhost) with a real camera and browser permissions. Database integration, Turnstile verification, and live camera behavior require the corresponding external services and have not been verified in an unconfigured workspace.

## Deploy to Vercel

1. Push the project to a Git provider and import it in Vercel.
2. Add all required environment variables to the Vercel project. Keep `SUPABASE_SERVICE_ROLE_KEY`, `RATE_LIMIT_SECRET`, and Turnstile secret server-only.
3. Add the public domain to Supabase Auth’s allowed site and redirect URLs, and to the Turnstile widget used for registrations.
4. Apply all Supabase migrations before opening registrations. Create the actual parish records and assign coordinators in the admin portal.
5. Create or verify the initial admin profile, configure the event, and test registration, ticket PDF, volunteer check-in, cancellation, and exports with test accounts.
6. Keep registration closed until capacity and date settings have been reviewed.

## Security and operations

- Keep attendee tables inaccessible to anonymous users. The public availability function returns aggregate counts only.
- Keep the service-role key out of browser code, logs, and source control. The application uses it only in server routes after role checks.
- Rate-limit buckets are pruned periodically by the database rate-limit function.
- The scanner denies entry when verification cannot reach Supabase. There is no offline approval mode.
- Use Supabase automated backups and point-in-time recovery where available. Export registrations and attendance reports before and after the event, and periodically test restoring a backup to a separate project.
- QR passes and recovery links are bearer credentials. Attendees should keep them private. If someone loses their recovery link or registered before recovery was available, an administrator can verify their identity and select **Replace QR** for their active registration. This invalidates the previous QR and issues a new pass with its own recovery link.

## Project layout

- `src/app`: App Router pages and server API routes.
- `src/components`: public, registration, ticket, scanner, and admin UI.
- `src/lib`: Supabase clients, authentication, validation, QR, request security, and shared utilities.
- `supabase/migrations`: PostgreSQL schema, functions, access rules, and seed event configuration.
- `tests`: domain and opt-in Supabase integration tests.
