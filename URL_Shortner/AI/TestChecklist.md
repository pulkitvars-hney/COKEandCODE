# Test Checklist

## Razorpay SDK client verification

- [x] PASS — `backend/test/razorpay.config.test.js`: 4 tests passed for lazy SDK initialization, exact credential mapping, singleton reuse, missing-key validation, and no client-side credential logging.
- [x] PASS — Complete backend suite with `FREE_URL_LIMIT=7`: 16 suites and 163 tests passed after adding the Razorpay configuration tests.
- [ ] NOT VERIFIED — No Razorpay API request was made; this milestone intentionally has no provider API operation.

## Razorpay plan provisioning verification

- [x] PASS — `backend/test/razorpayPlan.service.test.js` and `backend/test/provisionRazorpayPlans.test.js`: 2 suites and 7 tests passed for documented request payloads, paise prices, configured-ID reuse, no startup execution, provider/configuration failures, and no secret logging.
- [x] PASS — `backend/test/razorpay.config.test.js`: 4 client-configuration tests passed after a transient MongoMemory replica-set startup retry.
- [ ] NOT VERIFIED — No real Razorpay Plan was created. Provisioning remains a deliberate manual Test Mode operation.

## Billing interval compatibility

- [x] PASS — `backend/test/billingModels.test.js`, `backend/test/razorpayPlan.service.test.js`, and `backend/test/provisionRazorpayPlans.test.js`: 3 suites and 12 tests passed with internal `annual` and Razorpay `yearly` mapping.

## Razorpay-ready billing database verification

- [x] PASS — `backend/test/billingModels.test.js`, `backend/test/subscriptionPersistence.test.js`, and `backend/test/subscription.test.js`: 3 suites and 10 tests passed, covering indexes, model validation, paise pricing, idempotent events, concurrent Free creation, history, and downgrade persistence.
- [x] PASS — Node syntax checks completed for the Subscription, Payment, BillingEvent, subscription DAO, and subscription service files.
- [x] PASS — `git diff --check` completed without whitespace errors.
- [x] PASS — Complete backend suite with `FREE_URL_LIMIT=7`: 15 suites and 159 tests passed. An initial run without that documented setting had one existing URL test fail because it read `FREE_URL_LIMIT` as `NaN`; the configured run passed.

- [ ] Visit `/login` and `/signup`: each has one distinct card and the tab switcher selects the correct page.
- [ ] Click **Forgot password?** and submit an existing and a non-existing email; both show the same response.
- [ ] With email delivery configured, open the received reset link before its 15-minute expiry.
- [ ] Verify weak passwords and mismatched confirmation are rejected.
- [ ] Reset a password, then verify login works with the new password and prior sessions require login again.
- [ ] With Cloudinary test credentials configured, create an active URL and `POST /api/url/:id/qr`; verify the returned QR scans to the short URL, not the original destination.
- [ ] Verify a non-owner receives 403, inactive/expired URLs receive 409, and a repeated request returns the stored QR without another upload.
- [ ] Verify missing Cloudinary configuration and provider failures return a sanitized 503 without QR metadata.

## QR-02 automated verification

- [x] PASS — `backend/test/qr.test.js`: 13 tests passed (authorization, lifecycle eligibility, canonical payload, provider response, persistence, idempotency, failures, cleanup, and concurrent requests).
- [x] PASS — Existing backend suites passed with `FREE_URL_LIMIT=7`: 108 tests across authentication, analytics, subscriptions, URLs, expiry, and upgrades.
- [ ] NOT VERIFIED — Scan a QR image returned by a real Cloudinary-configured deployment; tests intentionally mock the external provider.

## Styled QR verification

- [ ] Generate each supported style and scan its downloaded PNG; it must resolve through the short URL and record analytics.
- [ ] Verify invalid styles/colors, non-owners, expired links, Cloudflare rate limits, and unavailable Cloudinary return safe errors.
- [ ] NOT VERIFIED — Real Cloudflare Workers AI and Cloudinary credentials are required for an end-to-end provider test.
- [x] PASS — `backend/test/styledQr.test.js`: 5 tests passed, including real local composition and decode with mocked providers.
- [x] PASS — `backend/test/qr.test.js`: 13 standard-QR regression tests passed.
- [x] PASS — Frontend production build and Oxlint passed.
- [x] PASS — Styled QR cache variant test verifies reuse of the same settings and independent storage/listing of different settings.
- [x] PASS — Transparent QR composition with perimeter artwork decodes to the exact tracked short URL.
- [x] PASS — Complete-artwork and busy-artwork QR compositions decode to the exact tracked short URL.
- [ ] NOT VERIFIED — `backend/test/qrQuota.test.js` could not start its MongoDB-memory replica set in this environment (`Mongod internal error (fassert() failure)`), so the quota regression suite must be rerun where the test MongoDB binary is healthy. It covers cache reuse, the Free limit, failed-reservation release, and concurrent reservations.

## AI analytics aggregation verification

- [x] PASS — `backend/test/analyticsSummary.test.js`: 3 tests passed for empty data, date boundaries, URL isolation, repeated and unknown visitors, missing fields, safe multi-referrer normalization, daily buckets, and percentages.
- [x] PASS — `backend/test/analytics.test.js`: 5 tests passed, including existing analytics API regressions and Brave detection from a `Sec-CH-UA` browser-brand hint.

## Groq analytics provider verification

- [x] PASS — `backend/test/groq.provider.test.js`: 5 mocked tests passed for valid strict JSON output, raw-field rejection before network access, malformed JSON, schema violations, missing configuration, provider failure, rate limiting, and timeout handling.
- [x] PASS — `backend/test/analyticsSummary.test.js` and `backend/test/analytics.test.js`: 7 aggregation and existing-analytics regression tests passed after the provider addition.
- [ ] NOT VERIFIED — A live Groq request was intentionally not run; it requires a deployment `GROQ_API_KEY`.

## Analytics insights API verification

- [x] PASS — `backend/test/analyticsInsights.test.js`: 12 mocked integration tests passed for authentication, strict input validation, ownership, missing URLs, empty periods, cache hits/misses, fingerprint changes, expired-ready regeneration, stale-lease token safety, concurrent stale-lease reclaim, waiter timeout, provider failure, and persistence failure cleanup.
- [x] PASS — Focused API, provider, and aggregation regression suite: 23 tests passed across `analyticsInsights`, `groq.provider`, `analyticsSummary`, and `analytics` test files.
- [x] PASS — Complete backend suite with the documented `FREE_URL_LIMIT=7` setting: 13 suites and 152 tests passed.
- [x] PASS — A real configured Groq key completed the authenticated `POST /api/analytics/:urlId/insights` flow against an isolated in-memory MongoDB dataset. The endpoint returned `200`, an uncached result, and the validated insights response shape; output deliberately omitted the key and generated content.
- [ ] NOT VERIFIED — MongoDB's asynchronous TTL monitor was not waited on directly; tests verify expiry through the application's cache-read and atomic reclaim query filters.

## AI analytics interface verification

- [x] PASS — `frontend` Oxlint completed with no findings during final verification.
- [x] PASS — `frontend` production build completed successfully during final verification.
- [ ] NOT VERIFIED — The frontend has no configured test runner or component-testing dependency. Period selection, loading, cached, empty-data, error, and retry states require browser-level verification against a running authenticated backend.
