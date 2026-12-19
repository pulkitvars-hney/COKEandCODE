const { GRACE_HOURS, PAST_DUE_RETRY_DAYS, LAST_CHANCE_EMAIL_AFTER_DAYS, PENDING_CHECKOUT_TTL_MINUTES, PRO_PRICE_PAISE, RAZORPAY_INTERVALS } = require("../src/constant/billing");
const { isProEntitled, proUrlExpiryFromDate } = require("../src/services/entitlement.service");
const { selectCurrentSubscription } = require("../scripts/migrate-billing-v1");

describe("billing foundation constants and entitlement", () => {
    test("centralizes approved billing values and maps annual only at the Razorpay boundary", () => {
        expect({ GRACE_HOURS, PAST_DUE_RETRY_DAYS, LAST_CHANCE_EMAIL_AFTER_DAYS, PENDING_CHECKOUT_TTL_MINUTES }).toEqual({ GRACE_HOURS: 72, PAST_DUE_RETRY_DAYS: 3, LAST_CHANCE_EMAIL_AFTER_DAYS: 2, PENDING_CHECKOUT_TTL_MINUTES: 60 });
        expect(PRO_PRICE_PAISE).toEqual({ monthly: 20_000, annual: 200_000 });
        expect(RAZORPAY_INTERVALS.annual).toEqual({ period: "yearly", interval: 1 });
    });

    test("honors active and past_due Pro entitlement, including legacy rows without entitledUntil", () => {
        const now = new Date("2026-01-01T00:00:00.000Z");
        const end = new Date("2026-01-02T00:00:00.000Z");
        expect(isProEntitled({ plan: "pro", status: "active", currentPeriodEnd: end }, now)).toBe(true);
        expect(isProEntitled({ plan: "pro", status: "past_due", currentPeriodEnd: new Date("2025-12-30T00:00:00.000Z") }, now)).toBe(true);
        expect(isProEntitled({ plan: "pro", status: "past_due", currentPeriodEnd: new Date("2025-12-28T00:00:00.000Z") }, now)).toBe(false);
        expect(isProEntitled({ plan: "pro", status: "halted", currentPeriodEnd: end }, now)).toBe(false);
        expect(proUrlExpiryFromDate(now).getTime() - now.getTime()).toBe(72 * 60 * 60 * 1000);
    });

    test("migration selects the newest active future record and reports duplicate candidates", () => {
        const now = new Date("2026-01-01T00:00:00.000Z");
        const selected = selectCurrentSubscription([
            { _id: "old", status: "active", currentPeriodEnd: "2026-02-01", createdAt: "2025-01-01" },
            { _id: "new", status: "active", currentPeriodEnd: "2026-03-01", createdAt: "2025-02-01" },
            { _id: "pending", status: "pending", currentPeriodEnd: "2026-04-01", createdAt: "2026-01-01" },
        ], now);
        expect(selected.current._id).toBe("new");
        expect(selected.hasConflict).toBe(true);
    });
});
