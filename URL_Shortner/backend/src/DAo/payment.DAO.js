const Payment = require("../models/payment.model");

const createPayment = (payment, session = null) => new Payment(payment).save({ session });
const findPaymentByProviderPaymentId = (providerPaymentId, session = null) => Payment.findOne({ providerPaymentId }).session(session);

module.exports = { createPayment, findPaymentByProviderPaymentId };
