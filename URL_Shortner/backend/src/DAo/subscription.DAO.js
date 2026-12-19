const subscriptionSchema=require("../models/subscription.model");

const createSubscription=async(subscriptionData,session=null)=>{
    const newSubscription=new subscriptionSchema(subscriptionData)
    return await newSubscription.save({session});
}

//?Find this user's subscription that is marked active and whose current subscription period has not ended.
const getActiveSubscriptionByUserId=async(userId,session=null)=>{
      return await subscriptionSchema.findOne({
        userId,
        isCurrent: true,
        status: "active",
        currentPeriodEnd: { $gt: new Date() }
    }).session(session);
}

const expireSubscriptionsByUserId=async(userId)=>{
    return await subscriptionSchema.updateMany({
        userId,
        status:"active",
        currentPeriodEnd:{$lte:new Date()},
    },
    {
            $set:{
                status:"expired",
                isCurrent: false,
            }
        })
}

const getSubscriptionHistory=async(userId)=>{
    return await subscriptionSchema.find({
        userId,
    }).sort({createdAt:-1});//!-1 helps in getting the newer one first
}

const deactivateSubscription = async (subscriptionId,session=null) => {
    return await subscriptionSchema.findByIdAndUpdate(
        subscriptionId,
        {
            status: "cancelled",
            isCurrent: false,
        },
        {
            returnDocument: "after",
            session,
        }
    );
};
const endCurrentProSubscription = async (subscriptionId, endData, session = null) => {
    return subscriptionSchema.findOneAndUpdate(
        { _id: subscriptionId, plan: "pro", isCurrent: true },
        {
            $set: {
                status: endData.status,
                isCurrent: false,
                entitlementLostAt: endData.entitlementLostAt,
                gracePeriodEndsAt: endData.gracePeriodEndsAt,
                cancelledAt: endData.cancelledAt ?? null,
                cancellationEffectiveAt: endData.cancellationEffectiveAt ?? null,
            },
        },
        { returnDocument: "after", session }
    );
};
const getSubscriptionById = async (subscriptionId, session = null) => {
    return await subscriptionSchema.findById(subscriptionId).session(session);
};
const getCurrentSubscriptionByUserId = async (userId, session = null) => subscriptionSchema.findOne({ userId, isCurrent: true }).session(session);
const getSubscriptionByExternalSubscriptionId = async (externalSubscriptionId, session = null) => subscriptionSchema.findOne({ externalSubscriptionId }).session(session);
const updateSubscriptionIfStatus = async (subscriptionId, expectedStatus, update, session = null) => subscriptionSchema.findOneAndUpdate(
    { _id: subscriptionId, status: Array.isArray(expectedStatus) ? { $in: expectedStatus } : expectedStatus },
    { $set: update },
    { returnDocument: "after", session }
);
module.exports={createSubscription,getActiveSubscriptionByUserId,getCurrentSubscriptionByUserId,getSubscriptionHistory,deactivateSubscription,expireSubscriptionsByUserId,endCurrentProSubscription,getSubscriptionById,getSubscriptionByExternalSubscriptionId,updateSubscriptionIfStatus}
