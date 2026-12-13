/*
 * Run with `node scripts/backfillSubscriptionCurrent.js` to report legacy
 * subscription records, then add `--apply` to backfill only unambiguous users.
 * It never deletes records or invents provider identifiers.
 */
require("dotenv").config();
const mongoose = require("mongoose");
const Subscription = require("../src/models/subscription.model");

const apply = process.argv.includes("--apply");

const run = async () => {
    if (!process.env.mongodb_key) throw new Error("mongodb_key is required");
    await mongoose.connect(process.env.mongodb_key);
    const now = new Date();
    const groups = await Subscription.aggregate([
        { $match: { isCurrent: { $exists: false } } },
        { $group: { _id: "$userId", records: { $push: "$$ROOT" } } },
    ]);
    const duplicates = [];
    const safe = [];

    for (const group of groups) {
        const activeCandidates = group.records.filter((record) =>
            record.status === "active" && record.currentPeriodEnd > now
        );
        if (activeCandidates.length > 1) {
            duplicates.push({ userId: String(group._id), subscriptionIds: activeCandidates.map((record) => String(record._id)) });
        } else {
            safe.push({ group, active: activeCandidates[0] ?? null });
        }
    }

    console.log(JSON.stringify({ legacyUserCount: groups.length, safeUserCount: safe.length, duplicates }, null, 2));
    if (!apply) return;
    if (duplicates.length) throw new Error("Resolve duplicate active legacy subscriptions before applying the backfill");

    for (const { group, active } of safe) {
        await Subscription.updateMany({ _id: { $in: group.records.map((record) => record._id) } }, { $set: { isCurrent: false } });
        if (active) await Subscription.updateOne({ _id: active._id }, { $set: { isCurrent: true } });
    }
    console.log(`Backfilled ${safe.length} users without deleting subscription history.`);
};

run()
    .catch((error) => { console.error(error); process.exitCode = 1; })
    .finally(async () => mongoose.disconnect());
