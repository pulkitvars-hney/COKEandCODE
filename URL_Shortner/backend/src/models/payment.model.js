const mongoose = require("mongoose");

const paymentSchema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    subscriptionId: { type: mongoose.Schema.Types.ObjectId, ref: "subscription", required: true },
    provider: { type: String, enum: ["razorpay"], required: true },
    providerPaymentId: { type: String, default: null, trim: true },
    providerOrderId: { type: String, default: null, trim: true },
    providerSubscriptionId: { type: String, default: null, trim: true },
    // Amounts are integers in the smallest currency unit (paise for INR).
    amount: { type: Number, required: true, min: 0, validate: { validator: Number.isInteger, message: "amount must be an integer in paise" } },
    currency: { type: String, default: "INR", required: true, uppercase: true, trim: true },
    status: { type: String, enum: ["created", "authorized", "captured", "failed", "refunded", "partially_refunded"], default: "created", required: true },
    paidAt: { type: Date, default: null },
    failedAt: { type: Date, default: null },
    failureReason: { type: String, default: null },
    appliedToEntitlement: { type: Boolean, default: false, required: true },
    needsReview: { type: Boolean, default: false, required: true },
    refundedAt: { type: Date, default: null },
}, { timestamps: true });

paymentSchema.index(
    { providerPaymentId: 1 },
    { unique: true, partialFilterExpression: { providerPaymentId: { $type: "string", $gt: "" } } }
);
paymentSchema.index({ subscriptionId: 1, createdAt: -1 });

module.exports = mongoose.model("Payment", paymentSchema);
