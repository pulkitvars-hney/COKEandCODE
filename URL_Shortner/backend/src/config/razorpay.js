const Razorpay = require("razorpay");
const ApiError = require("../utils/ApiError");

let razorpayClient;

const getRazorpay = () => {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;

    if (!keyId || !keySecret) {
        throw new ApiError(503, "Razorpay is not configured");
    }

    if (!razorpayClient) {
        razorpayClient = new Razorpay({
            key_id: keyId,
            key_secret: keySecret,
        });
    }

    return razorpayClient;
};

const getRazorpayPlanIds = () => {
    const monthly = process.env.RAZORPAY_MONTHLY_PLAN_ID;
    const yearly = process.env.RAZORPAY_YEARLY_PLAN_ID;

    if (!monthly || !yearly) {
        throw new ApiError(503, "Razorpay plans are not configured");
    }

    return { monthly, yearly };
};

module.exports = { getRazorpay, getRazorpayPlanIds };
