const crypto = require("crypto");
const UrlDao = require("../DAo/url.dao");
const AnalyticsInsightDao = require("../DAo/analyticsInsight.dao");
const { getAnalyticsSummary } = require("./Analytic.service");
const { generateInsights } = require("./aiProviders/groq.provider");
const ApiError = require("../utils/ApiError");

const PERIOD_DAYS = { "7d": 7, "30d": 30, "90d": 90 };
const CACHE_MS = 24 * 60 * 60 * 1000;
const LEASE_MS = 30_000;
const WAIT_ATTEMPTS = 20;
const wait = () => new Promise((resolve) => setTimeout(resolve, 50));

const getPeriodBounds = (period, now = new Date()) => {
    const periodEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
    return { periodStart: new Date(periodEnd.getTime() - (PERIOD_DAYS[period] * 24 * 60 * 60 * 1000)), periodEnd };
};

const stableValue = (value) => {
    if (value instanceof Date) return value.toISOString();
    if (Array.isArray(value)) return value.map(stableValue);
    if (value && typeof value === "object") return Object.keys(value).sort().reduce((result, key) => ({ ...result, [key]: stableValue(value[key]) }), {});
    return value;
};

const fingerprintFor = (summary, periodStart, periodEnd) => crypto.createHash("sha256")
    .update(JSON.stringify(stableValue({ periodStart, periodEnd, summary })))
    .digest("hex");

const responseData = (insight, cached) => ({
    urlId: String(insight.urlId), period: insight.period,
    periodStart: insight.periodStart, periodEnd: insight.periodEnd,
    generatedAt: insight.generatedAt, cached, insights: insight.insights,
});

const assertOwnedUrl = async (urlId, userId) => {
    const url = await UrlDao.getUrlById(urlId);
    if (!url) throw new ApiError(404, "Url not found");
    if (String(url.userId) !== String(userId)) throw new ApiError(403, "you are not authorized to view analytics for this url");
    return url;
};

const generateAnalyticsInsights = async (urlId, userId, period, now = new Date()) => {
    const url = await assertOwnedUrl(urlId, userId);
    const { periodStart, periodEnd } = getPeriodBounds(period, now);
    const summary = await getAnalyticsSummary(url._id, periodStart, periodEnd);
    if (summary.totalClicks === 0) throw new ApiError(422, "No analytics data is available for this period");

    const analyticsFingerprint = fingerprintFor(summary, periodStart, periodEnd);
    const cached = await AnalyticsInsightDao.findReadyInsight(url._id, period, analyticsFingerprint);
    if (cached) return responseData(cached, true);

    for (let attempt = 0; attempt < WAIT_ATTEMPTS; attempt += 1) {
        const generationToken = crypto.randomUUID();
        const generationNow = new Date();
        const expiresAt = new Date(generationNow.getTime() + CACHE_MS);
        const acquired = await AnalyticsInsightDao.acquireGeneration({
            urlId: url._id, userId, period, periodStart, periodEnd, analyticsFingerprint,
            generationToken, generationStartedAt: generationNow, expiresAt,
        }, new Date(generationNow.getTime() - LEASE_MS), generationNow);

        if (acquired.insight?.status === "ready") return responseData(acquired.insight, true);
        if (!acquired.acquired) {
            await wait();
            const waitingCache = await AnalyticsInsightDao.findReadyInsight(url._id, period, analyticsFingerprint);
            if (waitingCache) return responseData(waitingCache, true);
            continue;
        }

        try {
            const insights = await generateInsights(summary);
            const generatedAt = new Date();
            const saved = await AnalyticsInsightDao.completeGeneration(acquired.insight._id, generationToken, insights, generatedAt, expiresAt);
            if (!saved) throw new Error("Analytics insight generation lease was lost");
            return responseData(saved, false);
        } catch (error) {
            await AnalyticsInsightDao.releaseGeneration(acquired.insight._id, generationToken).catch((releaseError) => console.error("Analytics insight lease release failed", releaseError));
            if (error instanceof ApiError) throw error;
            console.error("Analytics insight persistence failed", error);
            throw new ApiError(503, "Analytics insights service is temporarily unavailable");
        }
    }
    throw new ApiError(503, "Analytics insights are being generated, please try again");
};

module.exports = { generateAnalyticsInsights, getPeriodBounds, fingerprintFor };
