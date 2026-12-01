const AnalyticsInsight = require("../models/analyticsInsight.model");

const findReadyInsight = async (urlId, period, analyticsFingerprint, now = new Date()) => AnalyticsInsight.findOne({
    urlId, period, analyticsFingerprint, status: "ready", expiresAt: { $gt: now },
}).lean();

const acquireGeneration = async (data, staleBefore, now = new Date()) => {
    try {
        return { acquired: true, insight: await AnalyticsInsight.create({ ...data, status: "generating" }) };
    } catch (error) {
        if (error?.code !== 11000) throw error;
    }

    const ready = await findReadyInsight(data.urlId, data.period, data.analyticsFingerprint, now);
    if (ready) return { acquired: false, insight: ready };

    // TTL removal is asynchronous. Reuse an expired ready cache record as a
    // new generation lease so its unique cache identity never blocks renewal.
    const expiredReady = await AnalyticsInsight.findOneAndUpdate(
        { urlId: data.urlId, period: data.period, analyticsFingerprint: data.analyticsFingerprint, status: "ready", expiresAt: { $lte: now } },
        {
            $set: { status: "generating", generationToken: data.generationToken, generationStartedAt: data.generationStartedAt, expiresAt: data.expiresAt },
            $unset: { insights: "", generatedAt: "" },
        },
        { returnDocument: "after" }
    );
    if (expiredReady) return { acquired: true, insight: expiredReady };

    const reclaimed = await AnalyticsInsight.findOneAndUpdate(
        { urlId: data.urlId, period: data.period, analyticsFingerprint: data.analyticsFingerprint, status: "generating", generationStartedAt: { $lt: staleBefore } },
        { $set: { generationToken: data.generationToken, generationStartedAt: data.generationStartedAt, expiresAt: data.expiresAt } },
        { returnDocument: "after" }
    );
    return reclaimed ? { acquired: true, insight: reclaimed } : { acquired: false, insight: null };
};

const completeGeneration = async (id, generationToken, insights, generatedAt, expiresAt) => AnalyticsInsight.findOneAndUpdate(
    { _id: id, status: "generating", generationToken },
    { $set: { status: "ready", insights, generatedAt, expiresAt }, $unset: { generationToken: "", generationStartedAt: "" } },
    { returnDocument: "after" }
).lean();

const releaseGeneration = async (id, generationToken) => AnalyticsInsight.deleteOne({ _id: id, status: "generating", generationToken });

module.exports = { findReadyInsight, acquireGeneration, completeGeneration, releaseGeneration };
