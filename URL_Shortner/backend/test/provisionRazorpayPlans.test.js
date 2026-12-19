jest.mock("../src/services/razorpayPlan.service", () => ({ createRazorpayPlan: jest.fn() }));

const { createRazorpayPlan } = require("../src/services/razorpayPlan.service");
const { provisionRazorpayPlans } = require("../scripts/provisionRazorpayPlans");

describe("Razorpay plan provisioning script", () => {
    beforeEach(() => createRazorpayPlan.mockReset());

    test("does not provision plans while imported", () => {
        expect(createRazorpayPlan).not.toHaveBeenCalled();
    });

    test("reuses configured plan IDs without calling Razorpay", async () => {
        const log = jest.fn();
        await expect(provisionRazorpayPlans({ monthlyPlanId: "plan_existing_month", yearlyPlanId: "plan_existing_year", log }))
            .resolves.toEqual({ monthly: "plan_existing_month", annual: "plan_existing_year" });
        expect(createRazorpayPlan).not.toHaveBeenCalled();
        expect(log).toHaveBeenCalledWith("monthly plan: reusing configured ID plan_existing_month");
        expect(log).toHaveBeenCalledWith("annual plan: reusing configured ID plan_existing_year");
    });

    test("creates missing plans and prints save instructions without secrets", async () => {
        const log = jest.fn();
        createRazorpayPlan.mockResolvedValueOnce({ id: "plan_new_month" }).mockResolvedValueOnce({ id: "plan_new_year" });

        await expect(provisionRazorpayPlans({ log })).resolves.toEqual({ monthly: "plan_new_month", annual: "plan_new_year" });
        expect(createRazorpayPlan).toHaveBeenNthCalledWith(1, "monthly");
        expect(createRazorpayPlan).toHaveBeenNthCalledWith(2, "annual");
        expect(log.mock.calls.flat()).not.toContain("test-secret");
        expect(log).toHaveBeenCalledWith("Save RAZORPAY_MONTHLY_PLAN_ID=plan_new_month in the backend .env before running this command again.");
    });

    test("propagates provider failures without logging secrets", async () => {
        const log = jest.fn();
        createRazorpayPlan.mockRejectedValueOnce(new Error("provider unavailable"));

        await expect(provisionRazorpayPlans({ log })).rejects.toThrow("provider unavailable");
        expect(log).not.toHaveBeenCalled();
    });
});
