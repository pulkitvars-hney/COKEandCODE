# Architecture

## Authentication

`frontend/src/components/auth/AuthForm.jsx` handles login and sign-up. `PasswordResetForm.jsx` handles requesting and completing password resets. `frontend/src/App.jsx` keeps these routes public.

The API route layer validates request bodies with Zod, controllers format responses, and `backend/src/services/auth.services.js` owns password-reset token lifecycle. User reset fields are deliberately `select: false` in the Mongoose model.

Google OAuth uses the authorization-code flow with a short-lived, HTTP-only state cookie. The callback exchanges the code server-side, reads the Google userinfo profile, then creates or links an account before issuing the existing access and refresh cookies.

## Subscription billing persistence

`subscription` remains the account-entitlement history. Its `plan`, `status`, and `isCurrent` fields are intentionally separate: only one current record can exist per user, while historical Pro records retain their plan and terminal status. The existing subscription service lazily creates one current Free record and includes a transaction-safe downgrade primitive that records immediate entitlement loss and a three-day URL grace deadline before creating the next current Free record.

`Payment` stores individual Razorpay payment attempts in integer paise, and `BillingEvent` is an idempotent ledger for future sanitized webhook payloads. These models are persistence-only; no Razorpay client, webhook route, or Checkout flow exists yet. `subscriptionPricing.js` centralizes INR Pro prices (monthly 20,000 paise; yearly 200,000 paise).

## Razorpay SDK configuration

`backend/src/config/razorpay.js` follows the existing provider-configuration boundary. `getRazorpay()` validates the backend-only `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` variables, then lazily creates and caches one official SDK client. Importing the module has no credential or network side effect, keeping unrelated tests and services independent of Razorpay configuration.

`getRazorpayPlanIds()` similarly validates the monthly and yearly plan IDs only when a future subscription service asks for them. `razorpayPlan.service.js` converts the centralized price constants into the documented `client.plans.create()` request shape. The separate `scripts/provisionRazorpayPlans.js` command is the only creation entry point; it never runs as part of backend startup and cannot write `.env` values.

Internal billing intervals use `monthly` and `annual`. `razorpayPlan.service.js` is the provider boundary that maps internal `annual` to Razorpay's required `yearly` period. The Subscription model accepts legacy `yearly` rows so historical data can be read without mutation; new application writes must use `annual`.

## Redirect analytics browser identity

The redirect controller records the request browser with `ua-parser-js`. Because Brave deliberately presents a Chrome-compatible User-Agent, it first checks the standard `Sec-CH-UA` browser-brand header for `Brave`; when the hint is absent, normal User-Agent parsing remains the fallback.

## QR generation

`POST /api/url/:id/qr` uses the existing route → controller → service → DAO flow. The QR service verifies owner and active/unexpired lifecycle state, generates a PNG for `buildShortUrl(url.shortUrl)`, and uploads it server-side through Cloudinary. `Url.qrCode` stores public ID, secure URL, format, encoded short URL, and generation time. A transient `qrCodeGeneration` MongoDB lease serializes first-time generation for a deterministic Cloudinary public ID.

`POST /api/url/:id/qr/styled` follows the same authorization and lifecycle flow. `styledQrCodes` retains variants keyed by normalized design configuration, while `styledQrCode` remains the latest compatible record. The complete Cloudflare artwork is the canvas; `sharp` applies only a soft circular quiet area beneath the compact QR. `qrcode`, `sharp`, and `jsqr` create, compose, and decode the final scan-verified PNG before Cloudinary upload.

`qrQuota.service.js` is shared by both generation services. For Free users it atomically reserves one of ten lifetime QR slots before a new provider call, completes it only after URL metadata persists, and releases it after a failure. `GET /api/url/qr-usage` exposes the authenticated user's remaining Free quota for the dashboard. Pro users do not reserve or consume QR quota.

## AI analytics aggregation

`backend/src/DAo/Analytic.DAO.js` owns `getAnalyticsSummary(urlId, periodStart, periodEnd)`. It uses one MongoDB `$facet` aggregation over the existing analytics collection, matching a URL and the half-open click-time range. The DAO converts optional dimensions to stable safe labels, calculates all percentages against the matched total-click count, and returns daily UTC buckets plus data-quality counts.

`backend/src/services/Analytic.service.js` exposes the aggregation as an internal service method. It performs no authorization itself because a future insights orchestration service must load the URL and verify ownership before it calls this reusable analytics primitive. No redirect or existing analytics API invokes this method yet.

## Groq analytics provider

`backend/src/services/aiProviders/groq.provider.js` is an isolated provider adapter. `generateInsights(summary)` accepts only the strict privacy-safe aggregate shape, sends it to Groq's chat-completions API using strict JSON-schema output, then validates the returned JSON with Zod before returning it. It uses native `fetch` and `AbortController`, so no provider SDK dependency was added.

The provider reads `GROQ_API_KEY`, optional `GROQ_AI_MODEL`, and optional `GROQ_AI_TIMEOUT_MS` only from backend environment variables. Missing configuration, timeouts, rate limits, upstream errors, malformed JSON, and schema-invalid output become sanitized `ApiError` values; provider details and credentials are not exposed.

## Analytics insights API and cache

`POST /api/analytics/:urlId/insights` follows the existing analytics route → validation/authentication middleware → controller → service pattern. `analyticsInsight.service.js` verifies ownership before aggregation, defines stable UTC calendar-day period bounds, rejects empty periods, fingerprints the safe summary and exact boundaries, then calls the Groq provider only after a cache miss.

`AnalyticsInsight` is a separate MongoDB model because generated insights have a different lifecycle from click events. A unique `{ urlId, period, analyticsFingerprint }` index is both the cache identity and concurrency guard. A record begins in `generating` state with a short token lease, then becomes `ready` only after a validated provider response persists. Ready entries expire through a TTL `expiresAt` index after 24 hours; a stale generating lease can be reclaimed safely.

TTL deletion is asynchronous, so `analyticsInsight.dao.js` independently rejects expired ready records during cache reads. On a duplicate-key acquisition attempt, it atomically changes an expired ready record into a new generating lease, removes its prior insights and generation timestamp, and assigns a new token. The update filter prevents two workers from reclaiming the same record.

## AI analytics interface

`frontend/src/components/analytics/AnalyticsPanel.jsx` owns the selected AI period and a React Query mutation for `POST /api/analytics/:urlId/insights`. It reuses `frontend/src/lib/api.js`, which already includes browser credentials, so no separate authentication client was introduced. The panel keeps the existing overview and recent-click queries intact and adds an independent AI insight card with explicit submit, pending, success, cached, empty-data, error, and retry states.
