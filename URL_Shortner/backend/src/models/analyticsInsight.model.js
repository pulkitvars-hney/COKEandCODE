const mongoose = require("mongoose");

const observationSchema = new mongoose.Schema({
    title: { type: String, required: true },
    description: { type: String, required: true },
    importance: { type: String, enum: ["high", "medium", "low"], required: true },
}, { _id: false });

const recommendationSchema = new mongoose.Schema({
    title: { type: String, required: true },
    description: { type: String, required: true },
}, { _id: false });

const insightsSchema = new mongoose.Schema({
    summary: { type: String, required: true },
    observations: { type: [observationSchema], required: true },
    recommendations: { type: [recommendationSchema], required: true },
    limitations: { type: [String], required: true },
}, { _id: false });

const analyticsInsightSchema = new mongoose.Schema({
    urlId: { type: mongoose.Schema.Types.ObjectId, ref: "Url", required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    period: { type: String, enum: ["7d", "30d", "90d"], required: true },
    periodStart: { type: Date, required: true },
    periodEnd: { type: Date, required: true },
    analyticsFingerprint: { type: String, required: true },
    status: { type: String, enum: ["generating", "ready"], default: "generating", required: true },
    generationToken: { type: String, select: false },
    generationStartedAt: { type: Date },
    insights: { type: insightsSchema, required: function requiredForReadyInsight() { return this.status === "ready"; } },
    generatedAt: { type: Date, required: function requiredForReadyInsight() { return this.status === "ready"; } },
    expiresAt: { type: Date, required: true },
}, { timestamps: true });

analyticsInsightSchema.index({ urlId: 1, period: 1, analyticsFingerprint: 1 }, { unique: true });
analyticsInsightSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("AnalyticsInsight", analyticsInsightSchema);
