const mongoose = require("mongoose");
const Analytics = require("../src/models/analytic.model");
const { getAnalyticsSummary } = require("../src/services/Analytic.service");

const periodStart = new Date("2026-01-01T00:00:00.000Z");
const periodEnd = new Date("2026-01-03T00:00:00.000Z");

const analyticsClick = (urlId, overrides = {}) => ({
    urlId,
    clickedAt: new Date("2026-01-01T12:00:00.000Z"),
    visitorId: "visitor-one",
    browser: "Chrome",
    os: "Windows",
    deviceType: "desktop",
    country: "India",
    city: "Delhi",
    referrer: "https://search.example/path?private=value",
    ...overrides,
});

describe("AI analytics aggregation", () => {
    test("returns an empty, consistently shaped summary when no clicks match", async () => {
        const summary = await getAnalyticsSummary(new mongoose.Types.ObjectId(), periodStart, periodEnd);

        expect(summary.totalClicks).toBe(0);
        expect(summary.visitors).toEqual(expect.objectContaining({ uniqueVisitors: 0, repeatVisitors: 0 }));
        expect(summary.distributions.devices).toEqual([]);
        expect(summary.dailyClicks).toEqual([]);
        expect(summary.dataQuality.browser).toEqual({ missingOrUnknownClickCount: 0, denominator: 0 });
    });

    test("aggregates a half-open period without mixing another URL and returns only safe referrer origins", async () => {
        const urlId = new mongoose.Types.ObjectId();
        const otherUrlId = new mongoose.Types.ObjectId();
        await Analytics.create([
            analyticsClick(urlId),
            analyticsClick(urlId, {
                clickedAt: new Date("2026-01-02T00:00:00.000Z"),
                visitorId: "visitor-one",
                browser: "Firefox",
                deviceType: "mobile",
                country: "United States",
                city: "New York",
                referrer: "https://social.example/a?token=secret",
            }),
            analyticsClick(urlId, {
                clickedAt: new Date("2026-01-02T23:59:59.999Z"),
                visitorId: "visitor-two",
                browser: "",
                os: null,
                deviceType: null,
                country: null,
                city: "Unknown",
                referrer: "",
            }),
            analyticsClick(urlId, { clickedAt: periodStart }),
            analyticsClick(urlId, { clickedAt: periodEnd }),
            analyticsClick(otherUrlId, { clickedAt: new Date("2026-01-01T13:00:00.000Z") }),
        ]);

        const summary = await getAnalyticsSummary(urlId, periodStart, periodEnd);

        expect(summary.totalClicks).toBe(4);
        expect(summary.visitors).toEqual({
            uniqueVisitors: 2,
            repeatVisitors: 1,
            repeatVisitorClicks: 3,
            identifiedClickCount: 4,
            identifiedClickPercentage: 100,
            missingOrUnknownVisitorIdCount: 0,
        });
        expect(summary.distributions.devices).toEqual(expect.arrayContaining([
            { label: "desktop", count: 2, percentageOfClicks: 50 },
            { label: "mobile", count: 1, percentageOfClicks: 25 },
            { label: "Unknown", count: 1, percentageOfClicks: 25 },
        ]));
        expect(summary.distributions.browsers).toEqual(expect.arrayContaining([
            { label: "Chrome", count: 2, percentageOfClicks: 50 },
            { label: "Firefox", count: 1, percentageOfClicks: 25 },
            { label: "Unknown", count: 1, percentageOfClicks: 25 },
        ]));
        expect(summary.distributions.referrers).toEqual(expect.arrayContaining([
            { label: "search.example", count: 2, percentageOfClicks: 50 },
            { label: "social.example", count: 1, percentageOfClicks: 25 },
            { label: "Direct", count: 1, percentageOfClicks: 25 },
        ]));
        expect(summary.distributions.referrers.some((item) => item.label.includes("token") || item.label.includes("path"))).toBe(false);
        expect(summary.dailyClicks).toEqual([
            { date: "2026-01-01", clicks: 2, percentageOfPeriodClicks: 50 },
            { date: "2026-01-02", clicks: 2, percentageOfPeriodClicks: 50 },
        ]);
        expect(summary.dataQuality).toEqual(expect.objectContaining({
            browser: { missingOrUnknownClickCount: 1, denominator: 4 },
            device: { missingOrUnknownClickCount: 1, denominator: 4 },
            operatingSystem: { missingOrUnknownClickCount: 1, denominator: 4 },
            country: { missingOrUnknownClickCount: 1, denominator: 4 },
            city: { missingOrUnknownClickCount: 1, denominator: 4 },
            referrer: { directOrUnavailableClickCount: 1, denominator: 4 },
        }));
    });

    test("excludes unknown visitor identifiers from unique and repeat visitor measures", async () => {
        const urlId = new mongoose.Types.ObjectId();
        await Analytics.create([
            analyticsClick(urlId, { visitorId: null }),
            analyticsClick(urlId, { visitorId: "Unknown" }),
            analyticsClick(urlId, { visitorId: "known-visitor" }),
        ]);

        const summary = await getAnalyticsSummary(urlId, periodStart, periodEnd);

        expect(summary.visitors).toEqual(expect.objectContaining({
            uniqueVisitors: 1,
            repeatVisitors: 0,
            identifiedClickCount: 1,
            identifiedClickPercentage: 33.33,
            missingOrUnknownVisitorIdCount: 2,
        }));
    });
});
