const { CreateShortUrlwithuser, GetOriginalUrl } = require("../services/shorturlhelper.service")
const ApiError = require("../utils/ApiError");
const ApiResponse = require("../utils/ApiResponse")
const { getMyUrls, deleteUrlService } = require("../services/shorturlhelper.service")
const { upgradeUrlToPro, upgradeAllUrlsToPro } = require("../services/subscription.service");
const AnalyticsService = require("../services/analytic.service");
const UAParser = require("ua-parser-js");
const crypto = require("crypto");
const { getLocationFromIp } = require("../utils/geoip.helper");
const { getOrCreateQrCode } = require("../services/qr.service");
const { getOrCreateStyledQrCode, getStyledQrCodes: fetchStyledQrCodes } = require("../services/styledQr.service");
const { getQrGenerationUsage } = require("../services/qrQuota.service");

// Brave deliberately uses a Chrome-compatible User-Agent for web
// compatibility. When it supplies its browser-brand client hint, prefer that
// explicit identity; otherwise retain the established UA-parser fallback.
const getBrowserName = (parsedUserAgent, browserBrands) => {
    if (/"Brave"\s*;/i.test(browserBrands || "")) {
        return "Brave";
    }

    return parsedUserAgent.browser.name || "Unknown";
};

async function createShortUrl(req, res) {
    const { originalUrl, alias } = req.body;
    // `req.body` is an object such as { originalUrl: "https://example.com" }.
    // Destructuring extracts the string that the URL schema expects to store.
    // Passing `req.body` directly would store an object and require `originalUrl.originalUrl` later.
    const shortUrl = await CreateShortUrlwithuser(originalUrl, req.user._id, alias);

    res.status(201).json({
        shortUrl
    });
}

async function redirectShortUrl(req, res) {
    const { shortUrl } = req.params;
    const url = await GetOriginalUrl(shortUrl);

    if (!url) {
        throw new ApiError(404, "Short URL not found");
    }

    // Analytics is best-effort and secondary to the redirect. A recording
    // failure must never replace the 302 with a 500, so every failure here
    // is logged and swallowed; the redirect below always runs.
    try {
        const userAgent = req.get("user-agent") || "";
        const parsedUserAgent = UAParser(userAgent);
        const ipAddress = req.ip || req.socket.remoteAddress || "";
        const location = await getLocationFromIp(ipAddress);
        const visitorId = crypto
            .createHash("sha256")
            .update(`${ipAddress}:${userAgent}`)
            .digest("hex");

        await AnalyticsService.logClick(url, {
            ipAddress,
            userAgent,
            browser: getBrowserName(parsedUserAgent, req.get("sec-ch-ua")),
            os: parsedUserAgent.os.name || "Unknown",
            deviceType: parsedUserAgent.device.type || "desktop",
            referrer: req.get("referer") || "",
            visitorId,
            ...location,
        });
    } catch (error) {
        console.error("Analytics recording failed; the redirect is unaffected.", error);
    }

    res.redirect(url.originalUrl);
}

async function fetchingmyurls(req, res) {
    const urls = await getMyUrls(req.user._id);
    return res.status(200).json(new ApiResponse(200, urls, "Urls Fetched succesfully"));
}

async function deletingmyurl(req, res) {
    const response = await deleteUrlService(req.params.id, req.user._id);
    return res.status(200).json(new ApiResponse(200, response, "Deltion successful"))
}

async function upgrademyurl(req, res) {
    const updatedUrl = await upgradeUrlToPro(req.user._id, req.params.id);
    return res.status(200).json(new ApiResponse(200, updatedUrl, "URL upgraded to Pro successfully"));
}

async function upgrademyurls(req, res) {
    const summary = await upgradeAllUrlsToPro(req.user._id);
    return res.status(200).json(new ApiResponse(200, summary, "Eligible URLs upgraded to Pro"));
}

async function generateQrCode(req, res) {
    const result = await getOrCreateQrCode(req.params.id, req.user._id);
    return res.status(result.created ? 201 : 200).json(
        new ApiResponse(
            result.created ? 201 : 200,
            result.data,
            result.created ? "QR code generated successfully" : "QR code fetched successfully"
        )
    );
}

async function generateStyledQrCode(req, res) {
    const result = await getOrCreateStyledQrCode(req.params.id, req.user._id, req.body);
    return res.status(result.created ? 201 : 200).json(new ApiResponse(
        result.created ? 201 : 200,
        result.data,
        result.created ? "Styled QR code generated successfully" : "Styled QR code fetched successfully"
    ));
}

async function getStyledQrCodes(req, res) {
    const data = await fetchStyledQrCodes(req.params.id, req.user._id);
    return res.status(200).json(new ApiResponse(200, data, "Styled QR codes fetched successfully"));
}

async function getQrUsage(req, res) {
    const data = await getQrGenerationUsage(req.user._id);
    return res.status(200).json(new ApiResponse(200, data, "QR generation usage fetched successfully"));
}

module.exports = { createShortUrl, redirectShortUrl, fetchingmyurls, deletingmyurl, upgrademyurl, upgrademyurls, generateQrCode, generateStyledQrCode, getStyledQrCodes, getQrUsage };
