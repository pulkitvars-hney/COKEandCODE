const { z } = require("zod");
const ApiError = require("../../utils/ApiError");

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const DEFAULT_MODEL = "openai/gpt-oss-20b";
const DEFAULT_TIMEOUT_MS = 20_000;

const distributionItemSchema = z.object({
    label: z.string(),
    count: z.number().nonnegative(),
    percentageOfClicks: z.number().min(0).max(100),
}).strict();

// The provider accepts only the exact privacy-safe shape returned by the
// analytics aggregation service. Strict objects prevent accidental future
// callers from attaching raw click or visitor data to the prompt.
const analyticsSummarySchema = z.object({
    periodStart: z.date(),
    periodEnd: z.date(),
    totalClicks: z.number().int().nonnegative(),
    visitors: z.object({
        uniqueVisitors: z.number().int().nonnegative(),
        repeatVisitors: z.number().int().nonnegative(),
        repeatVisitorClicks: z.number().int().nonnegative(),
        identifiedClickCount: z.number().int().nonnegative(),
        identifiedClickPercentage: z.number().min(0).max(100),
        missingOrUnknownVisitorIdCount: z.number().int().nonnegative(),
    }).strict(),
    distributions: z.object({
        devices: z.array(distributionItemSchema),
        browsers: z.array(distributionItemSchema),
        operatingSystems: z.array(distributionItemSchema),
        countries: z.array(distributionItemSchema),
        cities: z.array(distributionItemSchema),
        referrers: z.array(distributionItemSchema),
    }).strict(),
    dailyClicks: z.array(z.object({
        date: z.string(),
        clicks: z.number().int().nonnegative(),
        percentageOfPeriodClicks: z.number().min(0).max(100),
    }).strict()),
    dataQuality: z.object({
        browser: z.object({ missingOrUnknownClickCount: z.number().int().nonnegative(), denominator: z.number().int().nonnegative() }).strict(),
        device: z.object({ missingOrUnknownClickCount: z.number().int().nonnegative(), denominator: z.number().int().nonnegative() }).strict(),
        operatingSystem: z.object({ missingOrUnknownClickCount: z.number().int().nonnegative(), denominator: z.number().int().nonnegative() }).strict(),
        country: z.object({ missingOrUnknownClickCount: z.number().int().nonnegative(), denominator: z.number().int().nonnegative() }).strict(),
        city: z.object({ missingOrUnknownClickCount: z.number().int().nonnegative(), denominator: z.number().int().nonnegative() }).strict(),
        referrer: z.object({ directOrUnavailableClickCount: z.number().int().nonnegative(), denominator: z.number().int().nonnegative() }).strict(),
    }).strict(),
}).strict();

const insightSchema = z.object({
    summary: z.string().trim().min(1).max(600),
    observations: z.array(z.object({
        title: z.string().trim().min(1).max(120),
        description: z.string().trim().min(1).max(500),
        importance: z.enum(["high", "medium", "low"]),
    }).strict()).max(8),
    recommendations: z.array(z.object({
        title: z.string().trim().min(1).max(120),
        description: z.string().trim().min(1).max(500),
    }).strict()).max(6),
    limitations: z.array(z.string().trim().min(1).max(300)).max(6),
}).strict();

// Groq strict structured-output mode requires all object fields to be
// required and all objects to disallow additional properties.
const insightJsonSchema = {
    type: "object",
    additionalProperties: false,
    required: ["summary", "observations", "recommendations", "limitations"],
    properties: {
        summary: { type: "string", minLength: 1, maxLength: 600 },
        observations: {
            type: "array", maxItems: 8,
            items: {
                type: "object", additionalProperties: false,
                required: ["title", "description", "importance"],
                properties: {
                    title: { type: "string", minLength: 1, maxLength: 120 },
                    description: { type: "string", minLength: 1, maxLength: 500 },
                    importance: { type: "string", enum: ["high", "medium", "low"] },
                },
            },
        },
        recommendations: {
            type: "array", maxItems: 6,
            items: {
                type: "object", additionalProperties: false,
                required: ["title", "description"],
                properties: {
                    title: { type: "string", minLength: 1, maxLength: 120 },
                    description: { type: "string", minLength: 1, maxLength: 500 },
                },
            },
        },
        limitations: { type: "array", maxItems: 6, items: { type: "string", minLength: 1, maxLength: 300 } },
    },
};

const configuredTimeout = () => {
    const parsed = Number.parseInt(process.env.GROQ_AI_TIMEOUT_MS, 10);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_TIMEOUT_MS;
};

const buildMessages = (summary) => ([
    {
        role: "system",
        content: "You analyze URL shortener analytics for ordinary users. Use only the supplied aggregate data. Do not invent causes, traffic sources, visitor attributes, or outcomes. Return concise, practical insights. Treat data-quality values as limitations. Return JSON that matches the requested schema.",
    },
    {
        role: "user",
        content: `Analyze this privacy-safe analytics summary:\n${JSON.stringify(summary)}`,
    },
]);

const generateInsights = async (analyticsSummary) => {
    const summary = analyticsSummarySchema.parse(analyticsSummary);
    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) {
        throw new ApiError(503, "AI insights service is unavailable");
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), configuredTimeout());
    try {
        const response = await fetch(GROQ_URL, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${apiKey}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                model: process.env.GROQ_AI_MODEL || DEFAULT_MODEL,
                temperature: 0.2,
                messages: buildMessages(summary),
                response_format: {
                    type: "json_schema",
                    json_schema: { name: "analytics_insights", strict: true, schema: insightJsonSchema },
                },
            }),
            signal: controller.signal,
        });

        if (!response.ok) {
            throw new ApiError(503, response.status === 429 ? "AI insights service is busy, please try again" : "AI insights service is unavailable");
        }

        const responseBody = await response.json().catch(() => null);
        const content = responseBody?.choices?.[0]?.message?.content;
        if (typeof content !== "string") {
            throw new ApiError(502, "AI insights service returned an invalid response");
        }

        let parsed;
        try {
            parsed = JSON.parse(content);
        } catch (error) {
            throw new ApiError(502, "AI insights service returned an invalid response");
        }

        const validation = insightSchema.safeParse(parsed);
        if (!validation.success) {
            throw new ApiError(502, "AI insights service returned an invalid response");
        }
        return validation.data;
    } catch (error) {
        if (error instanceof ApiError) {
            throw error;
        }
        if (error?.name === "AbortError") {
            throw new ApiError(503, "AI insights service timed out, please try again");
        }
        throw new ApiError(503, "AI insights service is unavailable");
    } finally {
        clearTimeout(timeout);
    }
};

module.exports = { generateInsights };
