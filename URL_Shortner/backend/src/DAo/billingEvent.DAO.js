const BillingEvent = require("../models/billingEvent.model");

const createBillingEvent = (event, session = null) => new BillingEvent(event).save({ session });
const findBillingEvent = (provider, providerEventId, session = null) => BillingEvent.findOne({ provider, providerEventId }).session(session);

module.exports = { createBillingEvent, findBillingEvent };
