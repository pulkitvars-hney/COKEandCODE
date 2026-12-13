const { getRazorpay } = require("../config/razorpay");
const { SUBSCRIPTION_PRICING } = require("../constant/subscriptionPricing");

const PLAN_DEFINITIONS = Object.freeze({
    monthly: Object.freeze({
        period: "monthly",
        interval: 1,
        item: Object.freeze({
            name: "URL Shortener Pro Monthly",
            description: "Monthly Pro subscription for URL Shortener",
            amount: SUBSCRIPTION_PRICING.pro.monthly,
            currency: SUBSCRIPTION_PRICING.currency,
        }),
    }),
    annual: Object.freeze({
        period: "yearly",
        interval: 1,
        item: Object.freeze({
            name: "URL Shortener Pro Yearly",
            description: "Yearly Pro subscription for URL Shortener",
            amount: SUBSCRIPTION_PRICING.pro.annual,
            currency: SUBSCRIPTION_PRICING.currency,
        }),
    }),
});

const createRazorpayPlan = async (billingInterval) => {
    const definition = PLAN_DEFINITIONS[billingInterval];
    if (!definition) throw new Error("Unsupported Razorpay plan interval");

    return getRazorpay().plans.create(definition);
};

module.exports = { PLAN_DEFINITIONS, createRazorpayPlan };
