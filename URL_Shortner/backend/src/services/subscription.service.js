const mongoose = require("mongoose");
const { getUrlById, upgradeUrlById, upgradeFreeUrlsByUserId } = require("../DAo/url.dao")
const { createSubscription, getActiveSubscriptionByUserId, getSubscriptionHistory, deactivateSubscription, expireSubscriptionsByUserId, endCurrentProSubscription } = require("../DAo/subscription.DAO");

const ApiError = require("../utils/ApiError");
// const subscription=require("../models/subscription.model");

const {
    reserveFreeUrlSlot,
    releaseFreeUrlSlot,
    releaseFreeUrlSlots
} = require("../DAo/user.dao");

const createDefaultSubscription = async (userId) => {
    const currentPeriodStart = new Date();
    const currentPeriodEnd = new Date(currentPeriodStart);;
    currentPeriodEnd.setMonth(currentPeriodEnd.getMonth() + 1);
    return await createSubscription({
        userId,
        plan: "free",
        billingInterval: "monthly",
        status: "active",
        isCurrent: true,
        provider: "none",
        currentPeriodStart,
        currentPeriodEnd,
    });
}

const currentSubscription = async (userId) => {
    let subscription = await getActiveSubscriptionByUserId(userId);
    if (!subscription) {
        try {
            subscription = await createDefaultSubscription(userId);
        } catch (error) {
            // The partial unique index makes concurrent lazy creation safe. The
            // losing request returns the record created by the winning request.
            if (error?.code !== 11000) throw error;
            subscription = await getActiveSubscriptionByUserId(userId);
            if (!subscription) throw error;
        }
    }
    return subscription;
}

const SubscriptionHistory = async (userId) => {
    return await getSubscriptionHistory(userId);
}

const upgradeSubscription = async (userId, newPlan) => {
    const session = await mongoose.startSession();

    try {
        let newSubscription;

        await session.withTransaction(async () => {
            const activesubscription = await getActiveSubscriptionByUserId(userId, session);
            if (!activesubscription) {
                throw new ApiError(404, "No active subscription found")
            }
            if (activesubscription.plan === newPlan) {
                throw new ApiError(400, "user is already subscribed to this  plan");
            }

            await deactivateSubscription(activesubscription._id, session);

            const currentPeriodStart = new Date();
            const currentPeriodEnd = new Date(currentPeriodStart);
            currentPeriodEnd.setMonth(currentPeriodEnd.getMonth() + 1);

            newSubscription = await createSubscription({
                userId,
                plan: newPlan,
                currentPeriodStart,
                currentPeriodEnd
            }, session);
        });

        return newSubscription;
    } finally {
        await session.endSession();
    }
}

const expireUserSubscription = async (userId) => {
    return await expireSubscriptionsByUserId(userId);
}

const freeSubscriptionPeriod = () => {
    const currentPeriodStart = new Date();
    const currentPeriodEnd = new Date(currentPeriodStart);
    currentPeriodEnd.setMonth(currentPeriodEnd.getMonth() + 1);
    return { currentPeriodStart, currentPeriodEnd };
};

// Persistence primitive for a future verified cancellation or failed-payment
// handler. It deliberately does not alter URLs; their existing expiry worker
// remains responsible for enforcing the three-day URL grace lifecycle.
const downgradeProSubscriptionToFree = async (userId, status = "cancelled") => {
    if (!["cancelled", "expired", "halted", "past_due"].includes(status)) {
        throw new ApiError(400, "Invalid subscription downgrade status");
    }
    const session = await mongoose.startSession();
    try {
        let freeSubscription;
        await session.withTransaction(async () => {
            const activeSubscription = await getActiveSubscriptionByUserId(userId, session);
            if (!activeSubscription || activeSubscription.plan !== "pro") {
                throw new ApiError(404, "No current Pro subscription found");
            }
            const entitlementLostAt = new Date();
            const gracePeriodEndsAt = new Date(entitlementLostAt);
            gracePeriodEndsAt.setDate(gracePeriodEndsAt.getDate() + 3);
            const ended = await endCurrentProSubscription(activeSubscription._id, {
                status,
                entitlementLostAt,
                gracePeriodEndsAt,
                cancelledAt: status === "cancelled" ? entitlementLostAt : null,
                cancellationEffectiveAt: status === "cancelled" ? entitlementLostAt : null,
            }, session);
            if (!ended) throw new ApiError(409, "Subscription is no longer eligible for downgrade");
            freeSubscription = await createSubscription({
                userId,
                plan: "free",
                billingInterval: "monthly",
                status: "active",
                isCurrent: true,
                provider: "none",
                ...freeSubscriptionPeriod(),
            }, session);
        });
        return freeSubscription;
    } finally {
        await session.endSession();
    }
};

// A Pro URL expires at the subscription period end plus three days.
// This mirrors the expiry rule used when creating new Pro URLs.
const proUrlExpiryFromSubscription = (subscription) => {
    const expiresAt = new Date(subscription.currentPeriodEnd);
    expiresAt.setDate(expiresAt.getDate() + 3);
    return expiresAt;
}

const requireActiveProSubscription = async (userId) => {
    const subscription = await getActiveSubscriptionByUserId(userId);
    if (!subscription || subscription.plan !== "pro") {
        throw new ApiError(403, "An active Pro subscription is required");
    }
    return subscription;
}

// Explicit URL-level upgrade: only plan, subscriptionId, and expiresAt change.
// Destination, short code, owner, clicks, and analytics are never touched.
const upgradeUrlToPro = async (userId, urlId) => {
    const subscription = await requireActiveProSubscription(userId);
    const session = await mongoose.startSession();
    try {
        const result = await session.withTransaction(async () => {
            const url = await getUrlById(urlId, session);
            if (!url) {
                throw new ApiError(404, "No url found");
            }
            if (String(url.userId) !== String(userId)) {
                throw new ApiError(403, "Access forbidden");
            }
            if (url.plan === "pro") {
                throw new ApiError(409, "URL is already on the Pro plan");
            }
            if (!url.expiresAt || url.expiresAt <= new Date()) {
                throw new ApiError(400, "Expired URLs cannot be upgraded");
            }
            const setData = {
                plan: "pro",
                subscriptionId: subscription._id,
                expiresAt: proUrlExpiryFromSubscription(subscription),
            };
            const upgradeurl = await upgradeUrlById(
                url._id,
                userId,
                setData,
                session
            );
            if (!upgradeurl) {
                throw new ApiError(
                    409,
                    "URL IS NO LONGER ELIGIBlE FOR UPGRADE"
                )
            }
            // we are decrementing the counter for free slot 
            const releasedUser = await releaseFreeUrlSlot(
                userId,
                session
            );

            if (!releasedUser) {
                throw new ApiError(500, "Unable to release Free URL slot");
            }
            return upgradeurl
        });
        return result;
    } finally {
        await session.endSession();
    }
};

// Bulk promotion of every eligible Free link the user owns.
// The DAO filter selects only unexpired Free URLs of this owner, so already-Pro
// links and other users' links can never be modified. Each promoted document is
// independently valid, so a plain updateMany (no transaction) is sufficient.
const upgradeAllUrlsToPro = async (userId) => {
    const subscription = await requireActiveProSubscription(userId);
    const session = await mongoose.startSession();
    try {
        const result = await session.withTransaction(async () => {
            const setData = {
                plan: "pro",
                subscriptionId: subscription._id,
                expiresAt: proUrlExpiryFromSubscription(subscription),
            };
            const resultupgrade = await upgradeFreeUrlsByUserId(userId, setData, session);
            
            const modifiedCount = resultupgrade.modifiedCount ?? 0;
            if (modifiedCount>0) {
                const releasedUser=await releaseFreeUrlSlots(
                    userId,
                    modifiedCount,
                    session
                );
                if(!releasedUser){
                    throw new ApiError(
                        500,
                        "Unable to releasr the free slots "
                    )
                }
            }
            return {
                matchedCount:resultupgrade.matchedCount ?? 0,
                modifiedCount,
            };
        });
        return result;
    } finally {
        await session.endSession();
    }

}
    module.exports = { createDefaultSubscription, currentSubscription, SubscriptionHistory, upgradeSubscription, expireUserSubscription, downgradeProSubscriptionToFree, upgradeUrlToPro, upgradeAllUrlsToPro };
