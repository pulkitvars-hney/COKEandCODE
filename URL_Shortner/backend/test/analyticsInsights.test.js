jest.mock("../src/services/aiProviders/groq.provider", () => ({ generateInsights: jest.fn() }));

const request = require("supertest");
const mongoose = require("mongoose");
const app = require("../src/app");
const Url = require("../src/models/url.models");
const Analytics = require("../src/models/analytic.model");
const AnalyticsInsight = require("../src/models/analyticsInsight.model");
const AnalyticsInsightDao = require("../src/DAo/analyticsInsight.dao");
const { generateInsights } = require("../src/services/aiProviders/groq.provider");
const { fingerprintFor } = require("../src/services/analyticsInsight.service");
const ApiError = require("../src/utils/ApiError");

const user = { username: "insights_user", email: "insights@example.com", password: "Password@123" };
const insights = {
    summary: "Most visitors use mobile devices.",
    observations: [{ title: "Mobile traffic", description: "Mobile devices account for most recorded clicks.", importance: "high" }],
    recommendations: [{ title: "Prioritize mobile", description: "Check that the destination page works well on phones." }],
    limitations: [],
};

const cookieValue = (response) => response.headers["set-cookie"].find((value) => value.startsWith("accessToken=")).split(";")[0];
const login = async (data = user) => {
    await request(app).post("/api/auth/signup").send(data);
    return cookieValue(await request(app).post("/api/auth/login").send({ email: data.email, password: data.password }));
};
const createUrl = async (cookie, alias = "insights-link") => {
    await request(app).post("/api/url/create").set("Cookie", cookie).send({ originalUrl: "https://example.com/insights", alias });
    return Url.findOne({ shortUrl: alias });
};
const addClick = (url, overrides = {}) => Analytics.create({
    urlId: url._id, userId: url.userId, clickedAt: new Date(), visitorId: "insights-visitor",
    browser: "Chrome", os: "Windows", deviceType: "desktop", country: "India", city: "Delhi", referrer: "https://search.example/path?secret=value",
    ...overrides,
});

const generatingInsight = (url, overrides = {}) => ({
    urlId: url._id, userId: url.userId, period: "7d",
    periodStart: new Date("2026-01-01T00:00:00.000Z"), periodEnd: new Date("2026-01-08T00:00:00.000Z"),
    analyticsFingerprint: "a".repeat(64), generationToken: "original-token",
    generationStartedAt: new Date(Date.now() - 60_000), expiresAt: new Date(Date.now() + 60_000),
    ...overrides,
});

describe("Analytics insights API", () => {
    beforeAll(async () => { await AnalyticsInsight.init(); });
    beforeEach(() => { generateInsights.mockResolvedValue(structuredClone(insights)); });
    afterEach(() => { jest.restoreAllMocks(); generateInsights.mockReset(); });

    test("requires authentication and validates the URL ID and strict period body", async () => {
        expect((await request(app).post(`/api/analytics/${new mongoose.Types.ObjectId()}/insights`).send({ period: "7d" })).statusCode).toBe(401);
        const cookie = await login();
        expect((await request(app).post("/api/analytics/not-an-id/insights").set("Cookie", cookie).send({ period: "7d" })).statusCode).toBe(400);
        expect((await request(app).post(`/api/analytics/${new mongoose.Types.ObjectId()}/insights`).set("Cookie", cookie).send({ period: "1d" })).statusCode).toBe(400);
        expect((await request(app).post(`/api/analytics/${new mongoose.Types.ObjectId()}/insights`).set("Cookie", cookie).send({ period: "7d", extra: true })).statusCode).toBe(400);
    });

    test("checks missing URLs and ownership before aggregation or Groq", async () => {
        const cookie = await login();
        const missing = await request(app).post(`/api/analytics/${new mongoose.Types.ObjectId()}/insights`).set("Cookie", cookie).send({ period: "7d" });
        expect(missing.statusCode).toBe(404);

        const ownerCookie = await login({ username: "insights_owner", email: "insights-owner@example.com", password: "Password@123" });
        const url = await createUrl(ownerCookie, "insights-owned");
        const denied = await request(app).post(`/api/analytics/${url._id}/insights`).set("Cookie", cookie).send({ period: "7d" });
        expect(denied.statusCode).toBe(403);
        expect(generateInsights).not.toHaveBeenCalled();
    });

    test("returns 422 for a selected period with no clicks", async () => {
        const cookie = await login();
        const url = await createUrl(cookie);

        const response = await request(app).post(`/api/analytics/${url._id}/insights`).set("Cookie", cookie).send({ period: "7d" });

        expect(response.statusCode).toBe(422);
        expect(response.body.message).toBe("No analytics data is available for this period");
        expect(generateInsights).not.toHaveBeenCalled();
    });

    test("generates a cache miss and serves the same fingerprint from cache", async () => {
        const cookie = await login();
        const url = await createUrl(cookie);
        await addClick(url);

        const first = await request(app).post(`/api/analytics/${url._id}/insights`).set("Cookie", cookie).send({ period: "7d" });
        const second = await request(app).post(`/api/analytics/${url._id}/insights`).set("Cookie", cookie).send({ period: "7d" });

        expect(first.statusCode).toBe(200);
        expect(first.body.data).toEqual(expect.objectContaining({ urlId: String(url._id), period: "7d", cached: false, insights }));
        expect(second.statusCode).toBe(200);
        expect(second.body.data.cached).toBe(true);
        expect(generateInsights).toHaveBeenCalledTimes(1);
        expect(await AnalyticsInsight.countDocuments()).toBe(1);
    });

    test("changes the fingerprint when the selected-period aggregate changes", async () => {
        const cookie = await login();
        const url = await createUrl(cookie);
        await addClick(url);
        await request(app).post(`/api/analytics/${url._id}/insights`).set("Cookie", cookie).send({ period: "30d" });
        await addClick(url, { visitorId: "changed-summary-visitor", deviceType: "mobile" });

        const response = await request(app).post(`/api/analytics/${url._id}/insights`).set("Cookie", cookie).send({ period: "30d" });

        expect(response.statusCode).toBe(200);
        expect(response.body.data.cached).toBe(false);
        expect(generateInsights).toHaveBeenCalledTimes(2);
        expect(await AnalyticsInsight.countDocuments()).toBe(2);
    });

    test("serializes concurrent matching requests through one Groq generation lease", async () => {
        const cookie = await login();
        const url = await createUrl(cookie);
        await addClick(url);
        generateInsights.mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve(structuredClone(insights)), 80)));

        const [first, second] = await Promise.all([
            request(app).post(`/api/analytics/${url._id}/insights`).set("Cookie", cookie).send({ period: "7d" }),
            request(app).post(`/api/analytics/${url._id}/insights`).set("Cookie", cookie).send({ period: "7d" }),
        ]);

        expect(first.statusCode).toBe(200);
        expect(second.statusCode).toBe(200);
        expect([first.body.data.cached, second.body.data.cached].sort()).toEqual([false, true]);
        expect(generateInsights).toHaveBeenCalledTimes(1);
        expect(await AnalyticsInsight.countDocuments()).toBe(1);
    });

    test("uses exact period boundaries and stable summary serialization in its fingerprint", () => {
        const start = new Date("2026-01-01T00:00:00.000Z");
        const end = new Date("2026-01-08T00:00:00.000Z");
        const reorderedEquivalent = { distributions: { devices: [{ count: 1, label: "mobile" }] }, totalClicks: 1 };
        const sameValuesDifferentOrder = { totalClicks: 1, distributions: { devices: [{ label: "mobile", count: 1 }] } };

        expect(fingerprintFor(reorderedEquivalent, start, end)).toBe(fingerprintFor(sameValuesDifferentOrder, start, end));
        expect(fingerprintFor(reorderedEquivalent, start, end)).not.toBe(fingerprintFor(reorderedEquivalent, start, new Date("2026-01-09T00:00:00.000Z")));
        expect(fingerprintFor(reorderedEquivalent, start, end)).not.toBe(fingerprintFor({ ...reorderedEquivalent, totalClicks: 2 }, start, end));
    });

    test("does not let an expired lease token overwrite or delete a reclaimed lease", async () => {
        const cookie = await login();
        const url = await createUrl(cookie);
        const original = await AnalyticsInsight.create(generatingInsight(url));
        const reclaimed = await AnalyticsInsightDao.acquireGeneration({
            ...generatingInsight(url, { generationToken: "replacement-token", generationStartedAt: new Date(), expiresAt: new Date(Date.now() + 60_000) }),
        }, new Date(Date.now() - 30_000));

        expect(reclaimed.acquired).toBe(true);
        expect(reclaimed.insight._id).toEqual(original._id);
        await expect(AnalyticsInsightDao.completeGeneration(original._id, "original-token", insights, new Date(), new Date(Date.now() + 60_000))).resolves.toBeNull();
        await AnalyticsInsightDao.releaseGeneration(original._id, "original-token");
        const heldByReplacement = await AnalyticsInsight.findById(original._id).select("+generationToken");
        expect(heldByReplacement.generationToken).toBe("replacement-token");
        expect(heldByReplacement.status).toBe("generating");
    });

    test("regenerates an expired ready record before MongoDB's TTL monitor removes it", async () => {
        const cookie = await login();
        const url = await createUrl(cookie);
        await addClick(url);
        await request(app).post(`/api/analytics/${url._id}/insights`).set("Cookie", cookie).send({ period: "7d" });
        const cached = await AnalyticsInsight.findOne({ urlId: url._id, period: "7d" });
        await AnalyticsInsight.updateOne({ _id: cached._id }, { $set: { expiresAt: new Date(Date.now() - 1_000) } });
        const regeneratedInsights = { ...insights, summary: "Freshly regenerated analytics insights." };
        generateInsights.mockClear();
        generateInsights.mockResolvedValueOnce(regeneratedInsights);

        const response = await request(app).post(`/api/analytics/${url._id}/insights`).set("Cookie", cookie).send({ period: "7d" });

        expect(response.statusCode).toBe(200);
        expect(response.body.data.cached).toBe(false);
        expect(generateInsights).toHaveBeenCalledTimes(1);
        expect(await AnalyticsInsight.countDocuments({ urlId: url._id, period: "7d", analyticsFingerprint: cached.analyticsFingerprint })).toBe(1);
        const renewed = await AnalyticsInsight.findById(cached._id).lean();
        expect(renewed.status).toBe("ready");
        expect(renewed.insights).toEqual(regeneratedInsights);
    });

    test("allows exactly one concurrent acquisition to reclaim a stale generating lease", async () => {
        const cookie = await login();
        const url = await createUrl(cookie);
        const original = await AnalyticsInsight.create(generatingInsight(url));
        const now = new Date();
        const firstData = generatingInsight(url, { generationToken: "first-reclaimer", generationStartedAt: now, expiresAt: new Date(now.getTime() + 60_000) });
        const secondData = generatingInsight(url, { generationToken: "second-reclaimer", generationStartedAt: now, expiresAt: new Date(now.getTime() + 60_000) });

        const [first, second] = await Promise.all([
            AnalyticsInsightDao.acquireGeneration(firstData, new Date(now.getTime() - 30_000), now),
            AnalyticsInsightDao.acquireGeneration(secondData, new Date(now.getTime() - 30_000), now),
        ]);

        const winners = [first, second].filter((result) => result.acquired);
        expect(winners).toHaveLength(1);
        const stored = await AnalyticsInsight.findById(original._id).select("+generationToken");
        expect(stored.status).toBe("generating");
        expect(stored.generationToken).toBe(first.acquired ? "first-reclaimer" : "second-reclaimer");
        expect(await AnalyticsInsight.countDocuments({ urlId: url._id, period: "7d", analyticsFingerprint: "a".repeat(64) })).toBe(1);
    });

    test("returns a controlled error when a waiter exceeds its lease wait rather than starting another generation", async () => {
        const cookie = await login();
        const url = await createUrl(cookie);
        await addClick(url);
        let releaseProvider;
        generateInsights.mockImplementationOnce(() => new Promise((resolve) => { releaseProvider = () => resolve(structuredClone(insights)); }));
        const firstRequest = request(app).post(`/api/analytics/${url._id}/insights`).set("Cookie", cookie).send({ period: "7d" }).then((response) => response);
        for (let attempts = 0; generateInsights.mock.calls.length === 0 && attempts < 20; attempts += 1) {
            await new Promise((resolve) => setTimeout(resolve, 20));
        }

        const waitingRequest = await request(app).post(`/api/analytics/${url._id}/insights`).set("Cookie", cookie).send({ period: "7d" });
        expect(waitingRequest.statusCode).toBe(503);
        expect(waitingRequest.body.message).toBe("Analytics insights are being generated, please try again");
        expect(generateInsights).toHaveBeenCalledTimes(1);

        releaseProvider();
        expect((await firstRequest).statusCode).toBe(200);
    }, 10_000);

    test("returns sanitized provider and persistence failures without retaining a generation record", async () => {
        const cookie = await login();
        const url = await createUrl(cookie);
        await addClick(url);
        generateInsights.mockRejectedValueOnce(new ApiError(503, "AI insights service is unavailable"));

        const providerFailure = await request(app).post(`/api/analytics/${url._id}/insights`).set("Cookie", cookie).send({ period: "7d" });
        expect(providerFailure.statusCode).toBe(503);
        expect(await AnalyticsInsight.countDocuments()).toBe(0);

        jest.spyOn(AnalyticsInsightDao, "completeGeneration").mockRejectedValueOnce(new Error("database unavailable"));
        const persistenceFailure = await request(app).post(`/api/analytics/${url._id}/insights`).set("Cookie", cookie).send({ period: "7d" });
        expect(persistenceFailure.statusCode).toBe(503);
        expect(persistenceFailure.body.message).toBe("Analytics insights service is temporarily unavailable");
        expect(await AnalyticsInsight.countDocuments()).toBe(0);
    });
});
