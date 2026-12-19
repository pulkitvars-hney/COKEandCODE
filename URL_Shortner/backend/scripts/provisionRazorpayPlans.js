const { createRazorpayPlan } = require("../src/services/razorpayPlan.service");

const provisionRazorpayPlans = async ({
    monthlyPlanId = process.env.RAZORPAY_MONTHLY_PLAN_ID,
    yearlyPlanId = process.env.RAZORPAY_YEARLY_PLAN_ID,
    log = console.log,
} = {}) => {
    const plans = {};

    for (const [billingInterval, configuredPlanId, envName] of [
        ["monthly", monthlyPlanId, "RAZORPAY_MONTHLY_PLAN_ID"],
        ["annual", yearlyPlanId, "RAZORPAY_YEARLY_PLAN_ID"],
    ]) {
        if (configuredPlanId) {
            plans[billingInterval] = configuredPlanId;
            log(`${billingInterval} plan: reusing configured ID ${configuredPlanId}`);
            continue;
        }

        const plan = await createRazorpayPlan(billingInterval);
        plans[billingInterval] = plan.id;
        log(`${billingInterval} plan: created ${plan.id}`);
        log(`Save ${envName}=${plan.id} in the backend .env before running this command again.`);
    }

    return plans;
};

if (require.main === module) {
    provisionRazorpayPlans().catch(() => {
        console.error("Razorpay plan provisioning failed. Check server configuration and the Razorpay Dashboard.");
        process.exitCode = 1;
    });
}

module.exports = { provisionRazorpayPlans };
