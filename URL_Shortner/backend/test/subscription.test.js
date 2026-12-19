const request = require("supertest");
const app = require("../src/app");
const Subscription = require("../src/models/subscription.model");

const validUser = { username: "subscription_user", email: "subscription@example.com", password: "Password@123" };
const createAuthenticatedUser = async () => {
    const signup = await request(app).post("/api/auth/signup").send(validUser);
    const login = await request(app).post("/api/auth/login").send({ email: validUser.email, password: validUser.password });
    return { userId: signup.body.data.user._id, accessToken: login.headers["set-cookie"].find((value) => value.startsWith("accessToken=")).split(";")[0] };
};

describe("Subscription API", () => {
    test("the removed upgrade endpoint returns 404 and cannot grant Pro", async () => {
        const { userId, accessToken } = await createAuthenticatedUser();
        const response = await request(app).post("/api/subscription/upgrade").set("Cookie", accessToken).send({ plan: "pro" });
        expect(response.statusCode).toBe(404);
        expect(await Subscription.countDocuments({ userId, plan: "pro" })).toBe(0);
    });

    test("subscription history returns records sorted newest first", async () => {
        const { userId, accessToken } = await createAuthenticatedUser();
        const now = new Date();
        await Subscription.create({ userId, plan: "free", status: "cancelled", isCurrent: false, currentPeriodStart: now, currentPeriodEnd: now });
        await Subscription.create({ userId, plan: "pro", billingInterval: "annual", provider: "razorpay", status: "active", isCurrent: true, currentPeriodStart: now, currentPeriodEnd: new Date(Date.now() + 86_400_000), entitledUntil: new Date(Date.now() + 86_400_000) });
        const response = await request(app).get("/api/subscription/history").set("Cookie", accessToken);
        expect(response.statusCode).toBe(200);
        expect(response.body.data.map((subscription) => subscription.plan)).toEqual(["pro", "free"]);
    });
});
