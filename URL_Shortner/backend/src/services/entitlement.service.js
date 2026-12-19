const { GRACE_HOURS } = require("../constant/billing");

const addGracePeriod = (date) => new Date(new Date(date).getTime() + GRACE_HOURS * 60 * 60 * 1000);
const entitledUntilFor = (subscription) => {
    if (!subscription?.currentPeriodEnd) return null;
    return subscription.entitledUntil || (subscription.status === "past_due" ? addGracePeriod(subscription.currentPeriodEnd) : new Date(subscription.currentPeriodEnd));
};
const isProEntitled = (subscription, now = new Date()) => Boolean(
    subscription && subscription.plan === "pro" && ["active", "past_due"].includes(subscription.status) && entitledUntilFor(subscription) > now
);
const proUrlExpiryFromDate = (date) => addGracePeriod(date);

module.exports = { addGracePeriod, entitledUntilFor, isProEntitled, proUrlExpiryFromDate };
