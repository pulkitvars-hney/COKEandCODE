const mongoose = require("mongoose");
const Subscription = require("../src/models/subscription.model");
const { currentSubscription, downgradeProSubscriptionToFree } = require("../src/services/subscription.service");

describe("Subscription persistence transitions", () => {
    beforeAll(async () => Subscription.init());

    test("creates one current Free subscription under concurrent lazy requests", async () => {
        const userId = new mongoose.Types.ObjectId();
        const records = await Promise.all(Array.from({ length: 6 }, () => currentSubscription(userId)));
        expect(new Set(records.map((record) => String(record._id))).size).toBe(1);
        expect(await Subscription.countDocuments({ userId, isCurrent: true, plan: "free" })).toBe(1);
    });

    test("preserves historical Pro details and creates Free on immediate entitlement loss", async () => {
        const userId = new mongoose.Types.ObjectId();
        const start = new Date();
        const end = new Date(Date.now() + 86_400_000);
        const pro = await Subscription.create({ userId, plan: "pro", billingInterval: "monthly", provider: "razorpay", status: "active", isCurrent: true, currentPeriodStart: start, currentPeriodEnd: end, entitledUntil: end });
        const free = await downgradeProSubscriptionToFree(userId, "halted");
        const historicalPro = await Subscription.findById(pro._id);

        expect(historicalPro).toMatchObject({ plan: "pro", status: "halted", isCurrent: false });
        expect(historicalPro.entitlementLostAt).toEqual(expect.any(Date));
        expect(historicalPro.gracePeriodEndsAt.getTime() - historicalPro.entitlementLostAt.getTime()).toBe(3 * 24 * 60 * 60 * 1000);
        expect(free).toMatchObject({ plan: "free", status: "active", isCurrent: true });
        expect(await Subscription.countDocuments({ userId, isCurrent: true })).toBe(1);
    });
});
