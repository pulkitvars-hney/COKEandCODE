const GRACE_HOURS = 72;
const PAST_DUE_RETRY_DAYS = 3;
const LAST_CHANCE_EMAIL_AFTER_DAYS = 2;
const PENDING_CHECKOUT_TTL_MINUTES = 60;
const PRO_PRICE_PAISE = Object.freeze({ monthly: 20_000, annual: 200_000 });
const RAZORPAY_INTERVALS = Object.freeze({
    monthly: Object.freeze({ period: "monthly", interval: 1 }),
    annual: Object.freeze({ period: "yearly", interval: 1 }),
});

module.exports = { GRACE_HOURS, PAST_DUE_RETRY_DAYS, LAST_CHANCE_EMAIL_AFTER_DAYS, PENDING_CHECKOUT_TTL_MINUTES, PRO_PRICE_PAISE, RAZORPAY_INTERVALS };
