# Handover

## Razorpay SDK client

- The backend uses the official `razorpay` Node SDK (`2.9.8`). `backend/src/config/razorpay.js` exposes lazy `getRazorpay()` access to one reusable SDK client.
- It reads only `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` from the backend environment, validates both before construction, and returns a sanitized configuration error without logging either value.
- No Razorpay API calls, plans, customers, Checkout, orders, subscriptions, webhooks, frontend work, or database changes were added.

## Razorpay plan provisioning

- `backend/src/services/razorpayPlan.service.js` creates the centrally priced Test Mode Pro monthly and yearly Razorpay Plans.
- Run `npm run provision:razorpay-plans` from `backend` manually. It reuses `RAZORPAY_MONTHLY_PLAN_ID` and `RAZORPAY_YEARLY_PLAN_ID` when configured, otherwise creates only the missing plan and prints the exact `.env` entry to save.
- Plans are not provisioned on application startup. If a process is interrupted after Razorpay creates a plan but before its ID is saved, inspect the Test Mode Dashboard, save that plan ID, and rerun the command to avoid duplicates.
- `billingInterval` is now internally canonical as `monthly` or `annual`. Razorpay receives `monthly` or `yearly`; the annual-to-yearly conversion exists only in the plan-service provider boundary. Legacy `yearly` subscription rows remain readable and were not rewritten. Historical `stripe` records are supported alongside `none` and `razorpay` providers.

## Razorpay-ready billing database foundation

- Subscription persistence now distinguishes `plan`, lifecycle `status`, and `isCurrent`; history is preserved and MongoDB enforces at most one current subscription per user.
- Added provider-neutral Razorpay-ready fields, `Payment` (integer paise) and `BillingEvent` (future webhook idempotency ledger) models, plus centralized ₹200 monthly / ₹2000 yearly INR pricing constants.
- `downgradeProSubscriptionToFree` is a transaction-safe persistence primitive: it records immediate entitlement loss, a three-day grace deadline, preserves the historical Pro record, and creates the new current Free record. It does not alter URL expiry or add payment APIs.
- `backend/scripts/backfillSubscriptionCurrent.js` reports legacy records by default; `--apply` only backfills unambiguous users and refuses to modify duplicate active legacy records. It was not run against any deployment database.

## Auth updates

- Login and sign-up now share a single, bordered auth card with an explicit tab switcher, preventing the two visual surfaces from appearing merged.
- Sign-up now creates the same secure cookie session as login and redirects the new user to the dashboard.
- Login includes a **Forgot password?** link.
- Settings includes a **Reset password** action in its Security section.
- The username menu in the top-right includes **Log out**, wired to the same session-clearing flow as Settings.
- Location analytics use the visitor's public IP through `ipwho.is`. Localhost/private-network clicks cannot be geolocated. Set `TRUST_PROXY=1` when deploying behind one trusted reverse proxy so Express receives the real client IP.
- Redirect analytics identify Brave from its `Sec-CH-UA` browser-brand hint when the browser provides it. The User-Agent parser remains the fallback for Chrome and other browsers.
- Google OAuth is available from Login and Sign up. `GET /api/auth/google` starts OAuth and `/auth/google/callback` completes it, issues normal auth cookies, and redirects to the dashboard. Accounts with a matching verified Google email are linked; otherwise a new account is created.
- The ThemeContext Fast Refresh warning was removed by moving `useTheme` into its own hook module.
- Public frontend routes: `/forgot-password` and `/reset-password/:token`.
- Backend routes: `POST /api/auth/forgot-password` and `POST /api/auth/reset-password/:token`.

## Password reset security

- Reset requests always return the same success message, so an attacker cannot discover whether an email has an account.
- Only a SHA-256 hash of the random reset token is stored.
- Tokens expire after 15 minutes and are cleared once used.
- A successful password reset invalidates refresh-token sessions.

## Deployment note

The backend creates the secure reset token but intentionally never returns or logs it. Configure an email-delivery adapter/provider to send a link based on `PASSWORD_RESET_BASE_URL` before enabling the feature for end users.

## QR codes

- `POST /api/url/:id/qr` creates or returns an authenticated owner's active URL QR code.
- QR codes encode the canonical short link and are uploaded to Cloudinary server-side; configure the three `CLOUDINARY_*` variables in the deployment environment.
- Valid persisted QR metadata is reused. A MongoDB lease serializes generation and supports safe cleanup when persistence fails.

## Styled QR codes

- `POST /api/url/:id/qr/styled` accepts a supported style, optional short artwork prompt, and hex colors.
- Configure `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, and optional `CLOUDFLARE_AI_MODEL`; credentials stay backend-only.
- Styled QR artwork is generated separately from the QR pattern and the final PNG is decoded before upload. The dashboard offers a Styled QR modal with preview and download.
- The modal loads saved variants first. Different normalized configurations are retained independently and **Create another** opens the generation form without replacing an earlier design.
- The styled QR now uses the complete AI artwork with a soft circular quiet area behind the QR. Existing saved assets keep their prior appearance; generate a new configuration for the updated blend.
- Foreground and background color labels in the Styled QR modal explain their scan-contrast effects on hover.
- Free accounts have a lifetime total of 10 newly generated QR assets across standard and styled QR codes. Cached standard QR codes and matching styled variants do not use quota; active Pro subscriptions are unlimited. The user document stores a successful count plus short-lived reservation IDs so concurrent provider calls cannot exceed the limit and failed calls release only their own reservation.

## AI analytics aggregation

- `AnalyticDao.getAnalyticsSummary(urlId, periodStart, periodEnd)` produces an AI-safe analytics summary for the half-open time range `[periodStart, periodEnd)` in one MongoDB aggregation query.
- The summary includes click, visitor, distribution, daily, and data-quality data. Referrers are reduced to HTTP(S) hostnames or `Direct`/`Other`; it never returns IP addresses, visitor IDs, user agents, paths, or query strings.
- Unique and repeat visitor measurements use only populated, non-`Unknown` visitor IDs. The data-quality section reports the coverage limitation.

## Groq analytics provider

- `backend/src/services/aiProviders/groq.provider.js` sends only the strict, aggregation-summary shape to Groq and validates structured insight JSON before returning it.
- Configure `GROQ_API_KEY` server-side. `GROQ_AI_MODEL` defaults to `openai/gpt-oss-20b`; `GROQ_AI_TIMEOUT_MS` is optional and defaults to 20 seconds.
- The complete authenticated insight flow was exercised with a real Groq key against an isolated in-memory MongoDB dataset; it returned a validated, uncached `200` response without exposing the key or generated content in test output.
- `POST /api/analytics/:urlId/insights` now authenticates, validates the selected period, checks ownership, aggregates the safe summary, and returns either new or cached Groq insights.
- `AnalyticsInsight` caches ready insight payloads for 24 hours and uses a unique identity plus short generation lease to prevent duplicate provider calls for concurrent identical requests.
- Expired ready insight records are atomically converted back into a generation lease before MongoDB's asynchronous TTL monitor removes them, so the unique cache index never blocks a fresh analysis.

## AI analytics interface

- The existing Analytics panel now offers **Analyze with AI** with 7-, 30-, and 90-day selection. It uses the authenticated frontend API helper and remains an explicit user action; it never runs during normal overview loading.
- Results show summary, observations with importance, recommendations, data limitations, generated time, and a cached-result label. It has loading, empty-period, error/retry, and duplicate-submission-disabled states.
