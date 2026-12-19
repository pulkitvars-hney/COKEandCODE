require("dotenv").config();

const mongoose = require("mongoose");
const Subscription = require("../src/models/subscription.model");

const selectCurrentSubscription = (subscriptions, now = new Date()) => {
    const candidates = subscriptions
        .filter((subscription) => subscription.status === "active" && new Date(subscription.currentPeriodEnd) > now)
        .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    return { current: candidates[0] || null, hasConflict: candidates.length > 1 };
};

const migrateBillingV1 = async ({ SubscriptionModel = Subscription, dryRun = true, now = new Date() } = {}) => {
    const subscriptions = await SubscriptionModel.find({}).lean();
    const groups = new Map();
    for (const subscription of subscriptions) {
        const key = String(subscription.userId);
        groups.set(key, [...(groups.get(key) || []), subscription]);
    }
    const counts = { users: groups.size, changed: 0, conflicts: 0 };
    const operations = [];
    for (const records of groups.values()) {
        const { current, hasConflict } = selectCurrentSubscription(records, now);
        if (hasConflict) counts.conflicts += 1;
        for (const record of records) {
            const isCurrent = Boolean(current && String(record._id) === String(current._id));
            if (record.isCurrent !== isCurrent) {
                counts.changed += 1;
                operations.push({ updateOne: { filter: { _id: record._id }, update: { $set: { isCurrent } } } });
            }
        }
    }
    if (!dryRun && operations.length) await SubscriptionModel.bulkWrite(operations, { ordered: false });
    if (!dryRun) {
        const collection = SubscriptionModel.collection;
        await collection.createIndex({ userId: 1 }, { unique: true, partialFilterExpression: { isCurrent: true }, name: "user_current_subscription" });
        await collection.createIndex({ userId: 1 }, { unique: true, partialFilterExpression: { status: "pending" }, name: "user_pending_subscription" });
        await collection.createIndex({ provider: 1, externalSubscriptionId: 1 }, { unique: true, partialFilterExpression: { externalSubscriptionId: { $type: "string", $gt: "" } }, name: "provider_external_subscription" });
    }
    return counts;
};

if (require.main === module) {
    const dryRun = process.argv.includes("--dry-run");
    if (!process.env.mongodb_key) throw new Error("mongodb_key is required");
    mongoose.connect(process.env.mongodb_key)
        .then(async () => { console.log(await migrateBillingV1({ dryRun })); })
        .finally(() => mongoose.disconnect());
}

module.exports = { migrateBillingV1, selectCurrentSubscription };
