jest.mock("../src/config/razorpay", () => ({ getRazorpay: jest.fn() }));

const { getRazorpay } = require("../src/config/razorpay");
const { createRazorpayPlan } = require("../src/services/razorpayPlan.service");
const { SUBSCRIPTION_PRICING } = require("../src/constant/subscriptionPricing");
const ApiError = require("../src/utils/ApiError");

describe("Razorpay plan service", () => {
    const create = jest.fn();

    beforeEach(() => {
        create.mockReset();
        getRazorpay.mockReset();
        getRazorpay.mockReturnValue({ plans: { create } });
    });

    test("creates the monthly plan with centralized paise pricing", async () => {
        create.mockResolvedValue({ id: "plan_monthly" });

        await expect(createRazorpayPlan("monthly")).resolves.toEqual({ id: "plan_monthly" });
        expect(create).toHaveBeenCalledWith(expect.objectContaining({
            period: "monthly",
            interval: 1,
            item: expect.objectContaining({ amount: SUBSCRIPTION_PRICING.pro.monthly, currency: "INR" }),
        }));
    });

    test("maps the internal annual plan to Razorpay's yearly period", async () => {
        create.mockResolvedValue({ id: "plan_yearly" });

        await createRazorpayPlan("annual");
        expect(create).toHaveBeenCalledWith(expect.objectContaining({
            period: "yearly",
            interval: 1,
            item: expect.objectContaining({ amount: SUBSCRIPTION_PRICING.pro.annual, currency: "INR" }),
        }));
    });

    test("surfaces missing client configuration and provider failures without logging", async () => {
        const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
        getRazorpay.mockImplementation(() => { throw new ApiError(503, "Razorpay is not configured"); });
        await expect(createRazorpayPlan("monthly")).rejects.toThrow("Razorpay is not configured");

        getRazorpay.mockReturnValue({ plans: { create } });
        create.mockRejectedValue(new Error("provider unavailable"));
        await expect(createRazorpayPlan("annual")).rejects.toThrow("provider unavailable");
        expect(errorSpy).not.toHaveBeenCalled();
        errorSpy.mockRestore();
    });
});
