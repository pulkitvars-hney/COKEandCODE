const Analytics = require("../models/analytic.model");
const createAnalytic = async (data) => {
    return await Analytics.create(data);
};

const getRecentClicks = async (urlId, limit = 20) => {
    // Project only fields that are safe and useful for the recent-clicks API.
    // IP addresses, user agents, and visitor IDs stay internal analytics data.
    return Analytics.find({ urlId })
        .select("clickedAt browser os deviceType country city referrer")
        .sort({ clickedAt: -1 })
        .limit(limit)
        .lean();
};

// const getCountryStats = async (urlId) => {
//     return await getAnalyticsStats(urlId, "country");
// }

// const getBrowserStats = async (urlId) => {
//     return await getAnalyticsStats(urlId, "browser");
// }

// const getDeviceStats = async (urlId) => {
//     return await getAnalyticsStats(urlId, "deviceType");
// }

// const getOsStats = async (urlId) => {
//     return await getAnalyticsStats(urlId, "os");

// }
const getAnalyticsStats = async (urlId, field) => {
    return await Analytics.aggregate([
        {
            $match: { urlId }
        },
        
        {
            $group:{
                _id:`$${field}`,
                count:{
                    $sum:1,
                }
            }
        },
        {
            $sort:{
                count:-1,
            }
        }
    ])
}
const getUniqueVisitors = async (urlId) => {
    return await Analytics.distinct("visitorId", { urlId });
};

const getTimeline = async (urlId, dateFormat) => {
    return await Analytics.aggregate([
        {
            $match:{urlId}

        },{
            $group:{
                _id:{
                    $dateToString:{
                        format:dateFormat,
                        date:"$clickedAt",
                    }
                },
                clicks:{
                    $sum:1,
                }
            }
        },{
            $sort:{
                _id:1,
            }
        }
    ])
}

const getRepeatVisitors = async (urlId) => {
    return await Analytics.aggregate([
        {
            $match:{urlId}
        },
        {
            $group:{
                _id:"$visitorId",
                count:{
                    $sum:1,
                }
            }
        },{
            $match:{
                count:{$gt:1}
            }
        },{
            $count:"repeatVisitors"
            //repeatedVisitors will be the number of visitors who have visited the same url more than once
        }
    ])
}

const UNKNOWN = "Unknown";

// Analytics fields were recorded by older versions of the application as
// optional strings. Normalize them at this boundary so downstream consumers
// never have to distinguish null, blank, and "unknown" values.
const normalizeDimension = (value) => {
    if (typeof value !== "string") {
        return UNKNOWN;
    }

    const normalized = value.trim();
    return normalized && normalized.toLowerCase() !== "unknown" ? normalized : UNKNOWN;
};

// Referrers can contain paths and query strings. Only expose an HTTP(S)
// hostname to analytics consumers; malformed and unsupported values are kept
// in a safe aggregate category instead of being returned verbatim.
const normalizeReferrer = (value) => {
    const normalized = normalizeDimension(value);
    if (normalized === UNKNOWN) {
        return "Direct";
    }

    try {
        const url = new URL(normalized);
        if ((url.protocol === "http:" || url.protocol === "https:") && url.hostname) {
            return url.hostname.toLowerCase();
        }
    } catch (error) {
        // A malformed referrer is intentionally not surfaced to callers.
    }

    return "Other";
};

const percentageOf = (count, total) => total === 0 ? 0 : Number(((count / total) * 100).toFixed(2));

const toDistribution = (rows, totalClicks, normalizer = normalizeDimension) => {
    const counts = new Map();

    for (const row of rows) {
        const label = normalizer(row._id);
        counts.set(label, (counts.get(label) || 0) + row.count);
    }

    return [...counts.entries()]
        .map(([label, count]) => ({ label, count, percentageOfClicks: percentageOf(count, totalClicks) }))
        .sort((left, right) => right.count - left.count || left.label.localeCompare(right.label));
};

const unknownCount = (rows) => rows.reduce(
    (total, row) => total + (normalizeDimension(row._id) === UNKNOWN ? row.count : 0),
    0
);

// Returns an AI-safe, date-bounded summary in one database round trip. The
// end boundary is exclusive so adjacent periods do not double-count clicks.
const getAnalyticsSummary = async (urlId, periodStart, periodEnd) => {
    const [result] = await Analytics.aggregate([
        {
            $match: {
                urlId,
                clickedAt: { $gte: periodStart, $lt: periodEnd },
            },
        },
        {
            $facet: {
                totals: [{ $count: "totalClicks" }],
                visitors: [
                    { $group: { _id: "$visitorId", clicks: { $sum: 1 } } },
                ],
                devices: [{ $group: { _id: "$deviceType", count: { $sum: 1 } } }],
                browsers: [{ $group: { _id: "$browser", count: { $sum: 1 } } }],
                operatingSystems: [{ $group: { _id: "$os", count: { $sum: 1 } } }],
                countries: [{ $group: { _id: "$country", count: { $sum: 1 } } }],
                cities: [{ $group: { _id: "$city", count: { $sum: 1 } } }],
                referrers: [{ $group: { _id: "$referrer", count: { $sum: 1 } } }],
                dailyClicks: [
                    {
                        $group: {
                            _id: {
                                $dateToString: {
                                    date: "$clickedAt",
                                    format: "%Y-%m-%d",
                                    timezone: "UTC",
                                },
                            },
                            clicks: { $sum: 1 },
                        },
                    },
                    { $sort: { _id: 1 } },
                ],
            },
        },
    ]);

    const facets = result || {};
    const totalClicks = facets.totals?.[0]?.totalClicks || 0;
    const visitorCounts = new Map();

    for (const visitor of facets.visitors || []) {
        const visitorId = normalizeDimension(visitor._id);
        if (visitorId !== UNKNOWN) {
            visitorCounts.set(visitorId, (visitorCounts.get(visitorId) || 0) + visitor.clicks);
        }
    }

    const identifiedClickCount = [...visitorCounts.values()].reduce((total, count) => total + count, 0);
    const repeatVisitorCounts = [...visitorCounts.values()].filter((count) => count > 1);
    const referrerUnavailableCount = (facets.referrers || []).reduce(
        (total, row) => total + (normalizeDimension(row._id) === UNKNOWN ? row.count : 0),
        0
    );

    return {
        periodStart,
        periodEnd,
        totalClicks,
        visitors: {
            uniqueVisitors: visitorCounts.size,
            repeatVisitors: repeatVisitorCounts.length,
            repeatVisitorClicks: repeatVisitorCounts.reduce((total, count) => total + count, 0),
            identifiedClickCount,
            identifiedClickPercentage: percentageOf(identifiedClickCount, totalClicks),
            missingOrUnknownVisitorIdCount: totalClicks - identifiedClickCount,
        },
        distributions: {
            devices: toDistribution(facets.devices || [], totalClicks),
            browsers: toDistribution(facets.browsers || [], totalClicks),
            operatingSystems: toDistribution(facets.operatingSystems || [], totalClicks),
            countries: toDistribution(facets.countries || [], totalClicks),
            cities: toDistribution(facets.cities || [], totalClicks),
            referrers: toDistribution(facets.referrers || [], totalClicks, normalizeReferrer),
        },
        dailyClicks: (facets.dailyClicks || []).map((day) => ({
            date: day._id,
            clicks: day.clicks,
            percentageOfPeriodClicks: percentageOf(day.clicks, totalClicks),
        })),
        dataQuality: {
            browser: { missingOrUnknownClickCount: unknownCount(facets.browsers || []), denominator: totalClicks },
            device: { missingOrUnknownClickCount: unknownCount(facets.devices || []), denominator: totalClicks },
            operatingSystem: { missingOrUnknownClickCount: unknownCount(facets.operatingSystems || []), denominator: totalClicks },
            country: { missingOrUnknownClickCount: unknownCount(facets.countries || []), denominator: totalClicks },
            city: { missingOrUnknownClickCount: unknownCount(facets.cities || []), denominator: totalClicks },
            referrer: { directOrUnavailableClickCount: referrerUnavailableCount, denominator: totalClicks },
        },
    };
};

module.exports = {
    createAnalytic,
    getRecentClicks,
    getAnalyticsStats,
    getUniqueVisitors,
    getTimeline,
    getRepeatVisitors,
    getAnalyticsSummary,
};
