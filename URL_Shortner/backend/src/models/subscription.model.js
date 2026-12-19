const mongoose=require("mongoose");

const subscriptionSchema=new mongoose.Schema({
    userId:{
        type:mongoose.Schema.Types.ObjectId,
        ref:"User",
        required:true,
    },
    plan:{
        type:String,
        enum:["free","pro"],
        default:"free",
        required:true,
    },
    billingInterval: {
        type: String,
        // `yearly` remains readable for legacy rows. New internal writes use
        // `annual`; Razorpay's API mapping happens at the provider boundary.
        enum: ["monthly", "annual", "yearly"],
        default: "monthly",
        required: true,
    },
    status:{
        type:String,
        enum:["pending", "active", "past_due", "cancelled", "expired", "halted"],
        default:"active",
        required:true,
    },
    // Exactly one entitlement record is current for a user. Historical records
    // retain their original plan and status for subscription history.
    isCurrent: {
        type: Boolean,
        default: true,
        required: true,
    },
     currentPeriodStart:{
        type:Date,
        required:true,
     },
    currentPeriodEnd:{

        type:Date,
        required:true,
    },
    // "Has the user requested cancellation, but wants to keep using the plan until the current billing period ends?"
    cancelAtPeriodEnd:{
        type:Boolean,
        required:true,
        default:false,
    },
    provider:{
        type:String,
        enum:["none", "stripe", "razorpay"],
        default:"none",
        required: true,
    },
    customerId:{
        type:String,
        default:null,

    },
    externalSubscriptionId:{
        type:String,
        default:null,
        trim: true,
    },
    planId: {
        type: String,
        default: null,
        trim: true,
    },
    cancelledAt: {
        type: Date,
        default: null,
    },
    cancellationEffectiveAt: {
        type: Date,
        default: null,
    },
    entitlementLostAt: {
        type: Date,
        default: null,
    },
    gracePeriodEndsAt: {
        type: Date,
        default: null,
    },
    entitledUntil: { type: Date, default: null },
    cancelRequestedAt: { type: Date, default: null },
    checkoutVerifiedAt: { type: Date, default: null },
    lastEventAt: { type: Date, default: null },
    notificationsSent: { type: [String], default: [] },
    providerStatus: {
        type: String,
        default: null,
        trim: true,
    },
    lastProviderEventAt: {
        type: Date,
        default: null,
    }
},{timestamps:true});

subscriptionSchema.index(
    { userId: 1 },
    { name: "user_current_subscription", unique: true, partialFilterExpression: { isCurrent: true } }
);
subscriptionSchema.index(
    { userId: 1 },
    { name: "user_pending_subscription", unique: true, partialFilterExpression: { status: "pending" } }
);
subscriptionSchema.index(
    { provider: 1, externalSubscriptionId: 1 },
    {
        unique: true,
        name: "provider_external_subscription",
        partialFilterExpression: {
            externalSubscriptionId: { $type: "string", $gt: "" },
        },
    }
);
subscriptionSchema.index({ status: 1, entitledUntil: 1 });
subscriptionSchema.index({ userId: 1, createdAt: -1 });
subscriptionSchema.pre("validate", function pendingSubscriptionsAreNeverCurrent() {
    if (this.status === "pending") this.isCurrent = false;
});
module.exports=mongoose.model("subscription",subscriptionSchema);
