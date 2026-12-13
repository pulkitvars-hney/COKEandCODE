# Decisions

## Password reset tokens are never exposed by the API

The reset request response is intentionally generic and does not include a reset token. This prevents account enumeration and avoids leaking credentials through browser network logs. An email provider is required to deliver the reset link in production.

## Brave uses browser-brand client hints when available

Brave identifies itself with a Chrome-compatible User-Agent, so User-Agent-only parsing records it as Chrome. Redirect analytics now recognize an explicit `"Brave"` `Sec-CH-UA` brand and fall back to the existing parser otherwise. This is intentionally limited to Brave and does not add a new browser-detection subsystem; client headers remain informational and can be absent or spoofed.

## Separate auth-page cards

Branding, the login/sign-up switcher, heading, and form are inside one visual card. This provides a clear boundary against the warm page background and prevents the former merged appearance.

## QR images are server-generated and stored with a deterministic Cloudinary ID

The server creates PNG QR codes only for authenticated owners and encodes the canonical short URL, preserving redirect analytics. Cloudinary credentials remain server-only environment variables. Each URL uses `shortly/qr/<urlId>` and stores sanitized asset metadata in MongoDB so valid QR codes are reused. A short-lived database lease serializes concurrent generation; this avoids competing overwrites and lets a failing request delete its uploaded asset safely while it still owns the lease. A request waiting on another generator briefly polls for persisted metadata, then returns a retryable 503 if the lease does not resolve.

## AI styling never modifies QR modules

Cloudflare FLUX artwork is used only as a decorative background. The server overlays a separately generated high-contrast QR panel, decodes the final PNG, and uploads only when it exactly matches the tracked short URL. Styled assets use their own metadata and asset IDs, so they cannot overwrite the standard QR.

## Transparent QR composition with a deterministic fallback

Styled QR light modules are transparent, so the clean central canvas is visible without an opaque square panel. The dark QR modules and quiet zone remain crisp. If decoding fails, one retry strengthens the local high-contrast quiet area; this avoids uploading a design that cannot be scanned.

## Full-artwork styled QR blend

The complete AI artwork is now retained as the styled QR canvas instead of being split into four edge crops. A radial, background-matched quiet area is applied only beneath the QR; a failed scan strengthens that same local blend while retaining the artwork. This removes the pasted-panel appearance without weakening scan validation.

## Shared Free QR quota uses atomic reservations

Free accounts may create ten QR assets over their lifetime, shared by standard QR images and distinct styled variants. The persisted counter is authoritative rather than derived from URL records, because URL deletion must not restore quota. A reservation-ID array temporarily holds in-flight requests; MongoDB atomically enforces `completed + reserved < 10`, then a successful asset converts its own reservation into one completed generation. This prevents concurrency bypasses and lets a failed provider or upload release only its own slot. Pro accounts bypass the helper entirely.

## AI summaries use a half-open period and safe aggregation output

The AI aggregation primitive matches clicks in `[periodStart, periodEnd)`, so adjacent analysis periods cannot double-count a boundary click. It returns only aggregate counts and normalized labels. Referrers are parsed server-side and reduced to an HTTP(S) hostname, while malformed values become `Other` and blank/unknown values become `Direct`; paths, query strings, IP addresses, visitor IDs, and user agents never appear in the summary. Percentages use all matched clicks as their stated denominator. Unique/repeat visitor figures exclude missing or `Unknown` visitor IDs and expose identifier coverage in data quality, rather than treating missing identifiers as a single visitor.

## Groq uses strict structured output plus local validation

The Groq adapter requests strict JSON-schema output so the upstream API constrains the response shape, but it still performs Zod validation locally before returning data. This provides a second boundary against malformed or unexpected provider output and preserves the application's validation convention. The adapter validates its input as the exact aggregation-summary shape with strict objects, ensuring raw analytics fields cannot be added to the Groq prompt accidentally. Native `fetch` is used instead of a Groq SDK because the project already uses the platform HTTP client and no additional dependency is required.

## Insight cache identity includes the analytics fingerprint

An insight cache entry is identified by URL, requested period, and a SHA-256 fingerprint of the privacy-safe summary plus exact UTC period boundaries. This means an identical aggregate reuses a ready result, while new relevant traffic produces a different record and a fresh analysis. A unique MongoDB index makes that identity race-safe. A temporary `generating` state with a token lease prevents concurrent identical requests from issuing duplicate Groq calls; failures delete only the lease owned by that request. Ready entries use a 24-hour TTL as a retention bound, while their fingerprint protects correctness before TTL cleanup runs.

## Expired ready insight records are renewed in place

MongoDB's TTL monitor does not delete expired records immediately, so relying on it alone could leave a duplicate-key blocker. After confirming no valid ready cache entry exists, the insight DAO atomically matches only an expired `ready` record for the cache identity and turns it into a new generation lease. It unsets the old insight payload and generated time and assigns a fresh token. A second worker cannot match that same record after the first changes its status, and the token filters prevent a former owner from later overwriting or deleting the new lease.

## AI analysis is user-triggered in the analytics panel

The frontend does not request AI analysis automatically when analytics opens or when the period changes. The user explicitly selects an AI period and clicks **Analyze with AI**, avoiding unnecessary provider use. The action uses a React Query mutation rather than the overview query because it has provider and cache side effects. A pending mutation disables both the action and period controls; `422` is presented as an empty-data state, while other failures retain an explicit retry action.

## Subscription entitlement history is distinct from payment history

Subscription records keep the lifecycle and entitlement state; payments and provider events use separate collections. A partial unique `isCurrent` index allows historical records without weakening the one-current-entitlement invariant. Payment amounts are stored only as integer paise to avoid floating-point currency errors. The webhook ledger's unique provider event identity is the future idempotency boundary, while a stored event is not evidence that a signature has been verified.

## Immediate downgrade starts URL grace at entitlement loss

When entitlement is cancelled, halted, expired, or otherwise lost, the Pro subscription becomes historical immediately and records `entitlementLostAt`. `gracePeriodEndsAt` is calculated as that timestamp plus three days, rather than from the original billing end. A new current Free record is created atomically. URL-expiry enforcement remains unchanged and will be connected to this new timestamp in a future payment-lifecycle milestone.

## Razorpay client construction is lazy and cached

The Razorpay SDK client is created only when a future payment service calls `getRazorpay()`, after both required server-side credentials are present. This avoids credential-dependent side effects when the application loads and ensures all future payment services share one client. Missing configuration returns a generic `ApiError`; credential values are never logged or included in the message.

## Razorpay plans are manually provisioned and ID-configured

Razorpay plans are immutable, external provider resources, so plan provisioning is an explicit npm command rather than startup behavior. The command reuses configured plan IDs to make normal reruns idempotent. If interrupted after provider-side creation, it cannot discover the returned ID automatically; the operator must inspect the matching Test Mode Dashboard plan and save its ID before retrying, preventing unnecessary duplicates.

## Annual is the internal interval; yearly is Razorpay-only

`annual` is the canonical internal billing interval. Razorpay's Plan API calls the same cadence `yearly`, so the mapping is confined to the Razorpay plan service. The subscription schema retains `yearly` only as a legacy-readable value and retains `stripe` in its provider enum, preventing historical records from becoming invalid. No automatic migration is needed; a future data cleanup may convert legacy `yearly` rows to `annual` only after a separately reviewed backfill.
