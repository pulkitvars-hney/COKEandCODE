const analyticsService=require('../services/analytic.service');
const asyncHandler=require('../utils/asyncHandler');
const ApiResponse=require('../utils/ApiResponse');
const { generateAnalyticsInsights } = require("../services/analyticsInsight.service");
const getOverview=asyncHandler(async(req,res)=>{
    const {urlId}=req.params;
    const userId=req.user._id;
    const { interval } = req.validatedQuery;
    const overview=await analyticsService.getOverview(urlId,userId,interval);

    return res.status(200).json(
        new ApiResponse(200, overview, "Analytics overview fetched successfully")
    );
});

const getRecentClicks = asyncHandler(async (req, res) => {
    const { urlId } = req.params;
    const { limit } = req.validatedQuery;

    // The service validates URL ownership; the route validator enforces the limit (1-100).
    const recentClicks = await analyticsService.getRecentClicks(urlId, req.user._id, limit);

    return res.status(200).json(
        new ApiResponse(200, recentClicks, "Recent clicks fetched successfully")
    );
});

const getInsights = asyncHandler(async (req, res) => {
    const data = await generateAnalyticsInsights(req.params.urlId, req.user._id, req.body.period);
    return res.status(200).json(new ApiResponse(
        200,
        data,
        data.cached ? "Analytics insights fetched successfully" : "Analytics insights generated successfully"
    ));
});

module.exports={getOverview, getRecentClicks, getInsights};
