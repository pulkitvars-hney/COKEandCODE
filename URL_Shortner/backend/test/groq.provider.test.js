const { generateInsights } = require("../src/services/aiProviders/groq.provider");

const safeSummary = {
    periodStart: new Date("2026-01-01T00:00:00.000Z"),
    periodEnd: new Date("2026-01-08T00:00:00.000Z"),
    totalClicks: 4,
    visitors: { uniqueVisitors: 3, repeatVisitors: 1, repeatVisitorClicks: 2, identifiedClickCount: 4, identifiedClickPercentage: 100, missingOrUnknownVisitorIdCount: 0 },
    distributions: {
        devices: [{ label: "mobile", count: 3, percentageOfClicks: 75 }],
        browsers: [{ label: "Chrome", count: 4, percentageOfClicks: 100 }],
        operatingSystems: [{ label: "Android", count: 3, percentageOfClicks: 75 }],
        countries: [{ label: "India", count: 4, percentageOfClicks: 100 }],
        cities: [{ label: "Delhi", count: 4, percentageOfClicks: 100 }],
        referrers: [{ label: "search.example", count: 4, percentageOfClicks: 100 }],
    },
    dailyClicks: [{ date: "2026-01-01", clicks: 4, percentageOfPeriodClicks: 100 }],
    dataQuality: {
        browser: { missingOrUnknownClickCount: 0, denominator: 4 },
        device: { missingOrUnknownClickCount: 0, denominator: 4 },
        operatingSystem: { missingOrUnknownClickCount: 0, denominator: 4 },
        country: { missingOrUnknownClickCount: 0, denominator: 4 },
        city: { missingOrUnknownClickCount: 0, denominator: 4 },
        referrer: { directOrUnavailableClickCount: 0, denominator: 4 },
    },
};

const validInsights = {
    summary: "Most visits came from mobile Chrome users.",
    observations: [{ title: "Mobile audience", description: "Three of four clicks came from mobile devices.", importance: "high" }],
    recommendations: [{ title: "Optimize for mobile", description: "Confirm the destination page is easy to use on a phone." }],
    limitations: [],
};

const groqResponse = (content) => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content } }] }) });

describe("Groq analytics provider", () => {
    const originalFetch = global.fetch;
    const originalKey = process.env.GROQ_API_KEY;
    const originalTimeout = process.env.GROQ_AI_TIMEOUT_MS;

    beforeEach(() => {
        process.env.GROQ_API_KEY = "test-key";
        delete process.env.GROQ_AI_TIMEOUT_MS;
        global.fetch = jest.fn().mockResolvedValue(groqResponse(JSON.stringify(validInsights)));
    });

    afterEach(() => {
        global.fetch = originalFetch;
        if (originalKey === undefined) delete process.env.GROQ_API_KEY;
        else process.env.GROQ_API_KEY = originalKey;
        if (originalTimeout === undefined) delete process.env.GROQ_AI_TIMEOUT_MS;
        else process.env.GROQ_AI_TIMEOUT_MS = originalTimeout;
    });

    test("sends only the validated summary and returns validated structured insights", async () => {
        await expect(generateInsights(safeSummary)).resolves.toEqual(validInsights);

        const request = global.fetch.mock.calls[0][1];
        const body = JSON.parse(request.body);
        expect(request.headers.Authorization).toBe("Bearer test-key");
        expect(body.response_format).toEqual(expect.objectContaining({ type: "json_schema" }));
        expect(body.response_format.json_schema.strict).toBe(true);
        expect(body.messages[1].content).toContain("search.example");
        expect(body.messages[1].content).not.toContain("visitorId");
        expect(body.messages[1].content).not.toContain("ipAddress");
        expect(body.messages[1].content).not.toContain("userAgent");
    });

    test("rejects a summary that contains raw analytics fields before calling Groq", async () => {
        await expect(generateInsights({ ...safeSummary, visitorId: "do-not-send" })).rejects.toMatchObject({ name: "ZodError" });
        expect(global.fetch).not.toHaveBeenCalled();
    });

    test("returns a sanitized error for malformed JSON and schema violations", async () => {
        global.fetch.mockResolvedValueOnce(groqResponse("not-json"));
        await expect(generateInsights(safeSummary)).rejects.toMatchObject({ statusCode: 502, message: "AI insights service returned an invalid response" });

        global.fetch.mockResolvedValueOnce(groqResponse(JSON.stringify({ ...validInsights, observations: [{ ...validInsights.observations[0], importance: "urgent" }] })));
        await expect(generateInsights(safeSummary)).rejects.toMatchObject({ statusCode: 502, message: "AI insights service returned an invalid response" });
    });

    test("handles missing configuration, provider failures, and rate limits without exposing upstream details", async () => {
        delete process.env.GROQ_API_KEY;
        await expect(generateInsights(safeSummary)).rejects.toMatchObject({ statusCode: 503, message: "AI insights service is unavailable" });
        expect(global.fetch).not.toHaveBeenCalled();

        process.env.GROQ_API_KEY = "test-key";
        global.fetch.mockRejectedValueOnce(new Error("provider secret failure"));
        await expect(generateInsights(safeSummary)).rejects.toMatchObject({ statusCode: 503, message: "AI insights service is unavailable" });

        global.fetch.mockResolvedValueOnce({ ok: false, status: 429, json: async () => ({ error: { message: "account limits" } }) });
        await expect(generateInsights(safeSummary)).rejects.toMatchObject({ statusCode: 503, message: "AI insights service is busy, please try again" });
    });

    test("handles an aborted provider request as a timeout", async () => {
        global.fetch.mockImplementationOnce((_url, options) => new Promise((_resolve, reject) => {
            options.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
        }));
        process.env.GROQ_AI_TIMEOUT_MS = "1";

        await expect(generateInsights(safeSummary)).rejects.toMatchObject({ statusCode: 503, message: "AI insights service timed out, please try again" });
    });
});
