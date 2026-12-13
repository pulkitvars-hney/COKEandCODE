# Flows

## Forgot password

1. User opens `/forgot-password` from the login card or **Settings → Security → Reset password**, then submits an email.
2. The API validates the email and returns a generic success response.
3. For a matching account, the service generates a random token, stores only its hash and a 15-minute expiry.
4. The delivery adapter must email a link to `/reset-password/:token`.
5. The reset page submits the new password. The API verifies the token, saves the password, clears reset data, and revokes refresh-token sessions.

## Sign-up

1. User submits the sign-up form.
2. The API creates the account, issues access and refresh cookies, and returns a sanitized user object.
3. The client stores the user in its session query and redirects to `/dashboard`.

## Future verified Pro entitlement loss (persistence primitive)

1. A future verified provider workflow identifies the user's current Pro subscription and calls the subscription downgrade primitive.
2. A transaction marks that Pro record non-current, preserves its plan and terminal status, and records `entitlementLostAt` and `gracePeriodEndsAt` three days later.
3. The transaction creates one current active Free subscription.
4. No Razorpay API, Checkout, webhook, or URL lifecycle action is performed by this database-layer milestone.

## Location analytics

1. A short-link redirect records the visitor IP, browser, device, and referrer. It recognizes Brave from an explicit `Sec-CH-UA` brand hint, then otherwise uses User-Agent parsing.
2. Public IPs are resolved to country and city through the GeoIP helper.
3. Localhost and private-network IPs are intentionally not sent to the provider, so they display as `Unknown`.

## QR generation

1. An authenticated owner sends `POST /api/url/:id/qr`.
2. The API validates the ID, loads the URL, confirms ownership, and requires active status with a future expiry.
3. A valid persisted QR asset is returned immediately.
4. Otherwise, one request obtains a short MongoDB lease and, for a Free account, atomically reserves one of ten lifetime QR slots. It generates a PNG for the canonical short URL, uploads it to Cloudinary, saves the metadata, then completes that reservation.
5. Concurrent requests wait briefly and reuse the saved metadata. On an upload/persistence failure, the service returns a sanitized 503 and removes a newly uploaded asset only while it still owns the lease.

## Styled QR generation

1. The owner submits a style, optional prompt, and colors to `POST /api/url/:id/qr/styled`.
2. Cloudflare Workers AI returns base64 decorative artwork.
3. The backend uses the complete artwork, softly lightens the center beneath transparent QR light modules, decodes the final PNG, and retries once with a stronger local quiet area if needed.
4. Only a scan-verified PNG uploads to Cloudinary and persists as an independent styled variant. Free users reserve a shared QR slot only for a new variant; later requests with the same normalized settings reuse it without an AI call or quota use. A failed generation releases its reservation.

## AI analytics summary aggregation

1. A future authenticated insights flow calculates `periodStart` and `periodEnd` and verifies that the requesting user owns the URL.
2. The insights service calls `getAnalyticsSummary(urlId, periodStart, periodEnd)`.
3. The analytics DAO matches click records where `clickedAt >= periodStart` and `clickedAt < periodEnd`, then computes totals, visitor groups, dimension distributions, and UTC daily buckets in one `$facet` pipeline.
4. The DAO converts missing values to `Unknown`, strips referrers to safe HTTP(S) hostnames or `Direct`/`Other`, and supplies coverage counts before the future AI-provider step.

## Analytics insights API

1. An authenticated caller submits `POST /api/analytics/:urlId/insights` with strict `{ "period": "7d" | "30d" | "90d" }` input.
2. The API validates the ObjectId and body, loads the URL, and confirms its owner before aggregation or cache access.
3. The insights service creates UTC calendar-day bounds: the following UTC midnight is exclusive and the requested number of preceding calendar days is included.
4. It aggregates the privacy-safe summary and returns `422` when there are no clicks.
5. It hashes the summary together with the exact boundaries, then returns a matching ready cache entry when available.
6. On a miss, exactly one request creates or reclaims a short `generating` lease. An expired ready record is atomically reset to that lease state; other matching requests wait briefly for its ready cache result.
7. The lease owner calls Groq, persists only validated insights as `ready`, and returns `cached: false`. Cache waiters receive `cached: true`.

## AI analytics interface

1. A user opens an owned URL's existing analytics panel and selects 7, 30, or 90 days.
2. Clicking **Analyze with AI** sends the selected period through the established credentialed API helper.
3. The action is disabled while its mutation is pending, preventing duplicate submissions.
4. The panel renders loading placeholders, then either the structured insights with a cached badge, an empty-period explanation for `422`, or an error with retry for retryable failures.

## Groq insight generation (provider step)

1. A future authorized insights service passes the already-created aggregation summary to `generateInsights`.
2. The Groq provider rejects any input not matching the strict safe-summary schema before it makes a network request.
3. It requests strict JSON-schema output, parses the response, and validates summary, observations, recommendations, and limitations with Zod.
4. It returns validated insight data or a sanitized timeout, rate-limit, unavailable-service, or invalid-response error.
