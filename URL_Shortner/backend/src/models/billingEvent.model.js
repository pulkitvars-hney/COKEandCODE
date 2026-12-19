const mongoose = require("mongoose");

const billingEventSchema = new mongoose.Schema({
    provider: { type: String, enum: ["razorpay"], required: true },
    providerEventId: { type: String, required: true, trim: true },
    eventType: { type: String, required: true, trim: true },
    subscriptionId: { type: mongoose.Schema.Types.ObjectId, ref: "subscription", default: null },
    paymentId: { type: mongoose.Schema.Types.ObjectId, ref: "Payment", default: null },
    payloadHash: { type: String, required: true },
    // Future webhook handling must store only a deliberately sanitized payload.
    payload: { type: mongoose.Schema.Types.Mixed, default: null },
    rawPayload: { type: mongoose.Schema.Types.Mixed, default: null, select: false },
    status: { type: String, enum: ["received", "processing", "processed", "ignored", "failed"], default: "received", required: true },
    receivedAt: { type: Date, default: Date.now, required: true },
    processedAt: { type: Date, default: null },
    attempts: { type: Number, default: 0, min: 0, required: true },
    processingError: { type: String, default: null },
}, { timestamps: true });

billingEventSchema.index({ provider: 1, providerEventId: 1 }, { unique: true });
billingEventSchema.index({ status: 1, receivedAt: 1 });

module.exports = mongoose.model("BillingEvent", billingEventSchema);
