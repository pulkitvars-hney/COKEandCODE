const { PRO_PRICE_PAISE } = require("./billing");
const SUBSCRIPTION_PRICING = Object.freeze({ currency: "INR", pro: PRO_PRICE_PAISE });

module.exports = { SUBSCRIPTION_PRICING };
