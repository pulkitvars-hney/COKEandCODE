const express = require("express");
const { getOverview, getRecentClicks, getInsights } = require("../controllers/analytic.controller");
const { verifyjwt } = require("../middlewares/auth.middleware");
const { validate } = require("../middlewares/validate.middleware");
const {
    analyticsUrlIdParamsSchema,
    analyticsOverviewQuerySchema,
    recentClicksQuerySchema,
    analyticsInsightsBodySchema,
} = require("../validators/request.validators");
const router = express.Router();

router.get("/:urlId/overview", verifyjwt, validate(analyticsUrlIdParamsSchema, "params"), validate(analyticsOverviewQuerySchema, "query"), getOverview);
router.get("/:urlId/recent", verifyjwt, validate(analyticsUrlIdParamsSchema, "params"), validate(recentClicksQuerySchema, "query"), getRecentClicks);
router.post("/:urlId/insights", verifyjwt, validate(analyticsUrlIdParamsSchema, "params"), validate(analyticsInsightsBodySchema), getInsights);

module.exports = router;
