const mongoose = require("mongoose");
const Subscription = require("../src/models/subscription.model");
const Payment = require("../src/models/payment.model");
const BillingEvent = require("../src/models/billingEvent.model");
const { SUBSCRIPTION_PRICING } = require("../src/constant/subscriptionPricing");

const period = () => ({ currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) });
const userId = () => new mongoose.Types.ObjectId();

describe("Razorpay-ready billing models", () => {
    beforeAll(async () => {
        await Promise.all([Subscription.init(), Payment.init(), BillingEvent.init()]);
    });

    test("accepts valid Free and Pro subscriptions with provider defaults", async () => {
        const free = await Subscription.create({ userId: userId(), ...period() });
        const pro = await Subscription.create({
            userId: userId(), plan: "pro", billingInterval: "annual", provider: "razorpay",
            customerId: "cust_1", externalSubscriptionId: "sub_1", planId: "plan_yearly", ...period(),
        });
        expect(free).toMatchObject({ plan: "free", billingInterval: "monthly", status: "active", isCurrent: true, provider: "none" });
        expect(pro).toMatchObject({ plan: "pro", billingInterval: "annual", provider: "razorpay" });
    });

    test("rejects invalid subscription plan and status", async () => {
        await expect(new Subscription({ userId: userId(), plan: "gold", ...period() }).validate()).rejects.toThrow();
        await expect(new Subscription({ userId: userId(), status: "paid", ...period() }).validate()).rejects.toThrow();
    });

    test("permits history but enforces one current subscription and unique provider subscription IDs", async () => {
        const id = userId();
        const historical = await Subscription.create({ userId: id, plan: "pro", status: "cancelled", isCurrent: false, ...period() });
        expect(historical.plan).toBe("pro");
        await Subscription.create({ userId: id, ...period() });
        await expect(Subscription.create({ userId: id, ...period() })).rejects.toMatchObject({ code: 11000 });

        await Subscription.create({ userId: userId(), provider: "razorpay", externalSubscriptionId: "sub_unique", ...period() });
        await expect(Subscription.create({ userId: userId(), provider: "razorpay", externalSubscriptionId: "sub_unique", ...period() })).rejects.toMatchObject({ code: 11000 });
    });

    test("stores paise payments and enforces provider payment identity", async () => {
        const subscription = await Subscription.create({ userId: userId(), ...period() });
        const payment = await Payment.create({
            userId: subscription.userId, subscriptionId: subscription._id, provider: "razorpay",
            providerPaymentId: "pay_1", amount: SUBSCRIPTION_PRICING.pro.monthly, status: "captured", paidAt: new Date(),
        });
        expect(payment.amount).toBe(20_000);
        await Payment.create({ userId: subscription.userId, subscriptionId: subscription._id, provider: "razorpay", providerPaymentId: "pay_2", amount: SUBSCRIPTION_PRICING.pro.annual });
        await expect(Payment.create({ userId: subscription.userId, subscriptionId: subscription._id, provider: "razorpay", providerPaymentId: "pay_1", amount: 20_000 })).rejects.toMatchObject({ code: 11000 });
        await expect(new Payment({ userId: subscription.userId, subscriptionId: subscription._id, provider: "razorpay", amount: 20_000, status: "settled" }).validate()).rejects.toThrow();
    });

    test("records idempotent billing events and supports processing state updates", async () => {
        const event = await BillingEvent.create({ provider: "razorpay", providerEventId: "evt_1", eventType: "subscription.activated", payloadHash: "hash", payload: { subscription: { id: "sub_1" } } });
        expect(event.attempts).toBe(0);
        await expect(BillingEvent.create({ provider: "razorpay", providerEventId: "evt_1", eventType: "subscription.activated", payloadHash: "other" })).rejects.toMatchObject({ code: 11000 });
        await expect(new BillingEvent({ provider: "razorpay", providerEventId: "evt_2", eventType: "x", payloadHash: "hash", status: "done" }).validate()).rejects.toThrow();
        const processed = await BillingEvent.findByIdAndUpdate(event._id, { status: "processed", processedAt: new Date(), $inc: { attempts: 1 } }, { returnDocument: "after" });
        expect(processed).toMatchObject({ status: "processed", attempts: 1 });
    });
});
