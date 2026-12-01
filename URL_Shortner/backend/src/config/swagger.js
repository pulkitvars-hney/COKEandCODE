const swaggerJSDoc = require("swagger-jsdoc");

// Keep the API contract in one place so Swagger UI stays useful as the app grows.
const definition = {
    openapi: "3.0.3",
    info: {
        title: "Shortly API",
        version: "1.0.0",
        description: "API for creating short URLs, redirecting visitors, and viewing link analytics.",
    },
    servers: [{ url: "http://localhost:3000", description: "Local development" }],
    tags: [
        { name: "Authentication" },
        { name: "URLs" },
        { name: "Analytics" },
        { name: "Redirect" },
    ],
    components: {
        securitySchemes: {
            bearerAuth: {
                type: "http",
                scheme: "bearer",
                bearerFormat: "JWT",
                description: "Use the access token returned at login. Browser clients may alternatively use the HTTP-only cookie.",
            },
        },
        schemas: {
            Credentials: {
                type: "object",
                required: ["email", "password"],
                properties: {
                    email: { type: "string", format: "email", example: "user@example.com" },
                    password: { type: "string", format: "password", example: "password123" },
                },
            },
            LoginRequest: {
                type: "object",
                required: ["identifier", "password"],
                properties: {
                    identifier: { type: "string", example: "user@example.com", description: "Registered email address or username" },
                    password: { type: "string", format: "password", example: "password123" },
                },
            },
            SignupRequest: {
                allOf: [
                    { $ref: "#/components/schemas/Credentials" },
                    { type: "object", required: ["username"], properties: { username: { type: "string", example: "pulkit" } } },
                ],
            },
            CreateUrlRequest: {
                type: "object",
                required: ["originalUrl"],
                properties: { originalUrl: { type: "string", format: "uri", example: "https://example.com/article" } },
            },
            RecentClick: {
                type: "object",
                properties: {
                    timestamp: { type: "string", format: "date-time" },
                    browser: { type: "string", example: "Chrome" },
                    os: { type: "string", example: "Windows" },
                    device: { type: "string", example: "desktop" },
                    country: { type: "string", nullable: true, example: "India" },
                    city: { type: "string", nullable: true, example: "Delhi" },
                    referrer: { type: "string", nullable: true, example: "https://google.com" },
                },
            },
        },
    },
    paths: {
        "/api/auth/signup": {
            post: { tags: ["Authentication"], summary: "Create an account", requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/SignupRequest" } } } }, responses: { 201: { description: "Account created" }, 400: { description: "Invalid account details" } } },
        },
        "/api/auth/login": {
            post: { tags: ["Authentication"], summary: "Log in with email or username and receive auth cookies", requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/LoginRequest" } } } }, responses: { 200: { description: "Login successful" }, 400: { description: "Invalid login request" }, 401: { description: "Invalid credentials" } } },
        },
        "/api/auth/me": {
            get: { tags: ["Authentication"], summary: "Get the active user", security: [{ bearerAuth: [] }], responses: { 200: { description: "Current user" }, 401: { description: "Authentication required" } } },
        },
        "/api/auth/refresh-token": {
            post: { tags: ["Authentication"], summary: "Refresh authentication cookies", responses: { 200: { description: "Tokens refreshed" }, 401: { description: "Missing, invalid, or expired refresh token" } } },
        },
        "/api/auth/logout": {
            post: { tags: ["Authentication"], summary: "Log out", security: [{ bearerAuth: [] }], responses: { 200: { description: "Logged out" }, 401: { description: "Authentication required" } } },
        },
        "/api/url/create": {
            post: { tags: ["URLs"], summary: "Create a short URL", security: [{ bearerAuth: [] }], requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/CreateUrlRequest" } } } }, responses: { 201: { description: "Short URL created" }, 400: { description: "Invalid original URL" }, 401: { description: "Authentication required" } } },
        },
        "/api/url/myurls": {
            get: { tags: ["URLs"], summary: "List the current user's URLs", security: [{ bearerAuth: [] }], responses: { 200: { description: "Saved URLs" }, 401: { description: "Authentication required" } } },
        },
        "/api/url/{id}/qr": {
            post: {
                tags: ["URLs"],
                summary: "Generate or retrieve a QR PNG for an owned active URL",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
                responses: {
                    200: { description: "Existing QR code returned" },
                    201: { description: "QR code generated and stored" },
                    400: { description: "Invalid URL ID" },
                    401: { description: "Authentication required" },
                    403: { description: "URL belongs to another user" },
                    404: { description: "URL not found" },
                    409: { description: "URL is not active" },
                    503: { description: "QR provider unavailable" },
                },
            },
        },
        "/api/url/{id}/qr/styled": {
            post: {
                tags: ["URLs"], summary: "Generate or retrieve an AI-styled QR PNG for an owned active URL", security: [{ bearerAuth: [] }],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
                requestBody: {
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                properties: {
                                    prompt: { type: "string", maxLength: 160 },
                                    style: { type: "string", enum: ["minimal", "geometric", "nature", "abstract"] },
                                    foregroundColor: { type: "string", example: "#111827" },
                                    backgroundColor: { type: "string", example: "#FFFFFF" },
                                },
                            },
                        },
                    },
                },
                responses: { 200: { description: "Existing matching styled QR returned" }, 201: { description: "Styled QR generated" }, 400: { description: "Invalid request" }, 401: { description: "Authentication required" }, 403: { description: "URL belongs to another user" }, 409: { description: "URL is not active" }, 503: { description: "AI, validation, or storage service unavailable" } },
            },
        },
        "/api/url/{id}": {
            delete: { tags: ["URLs"], summary: "Delete an owned URL", security: [{ bearerAuth: [] }], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { 200: { description: "URL deleted" }, 403: { description: "URL belongs to another user" }, 404: { description: "URL not found" } } },
        },
        "/api/{shortUrl}": {
            get: { tags: ["Redirect"], summary: "Redirect a short URL to its original destination", parameters: [{ name: "shortUrl", in: "path", required: true, schema: { type: "string" } }], responses: { 302: { description: "Redirected to original URL" }, 404: { description: "Short URL not found" } } },
        },
        "/api/analytics/{urlId}/overview": {
            get: { tags: ["Analytics"], summary: "Get overview analytics for an owned URL", security: [{ bearerAuth: [] }], parameters: [{ name: "urlId", in: "path", required: true, schema: { type: "string" } }, { name: "interval", in: "query", schema: { type: "string", enum: ["day", "week", "month", "year"], default: "day" } }], responses: { 200: { description: "Analytics overview" }, 403: { description: "URL belongs to another user" }, 404: { description: "URL not found" } } },
        },
        "/api/analytics/{urlId}/recent": {
            get: { tags: ["Analytics"], summary: "Get recent clicks for an owned URL", security: [{ bearerAuth: [] }], parameters: [{ name: "urlId", in: "path", required: true, schema: { type: "string" } }, { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 20 } }], responses: { 200: { description: "Recent click events", content: { "application/json": { schema: { type: "array", items: { $ref: "#/components/schemas/RecentClick" } } } } }, 400: { description: "Invalid limit" }, 403: { description: "URL belongs to another user" }, 404: { description: "URL not found" } } },
        },
        "/api/analytics/{urlId}/insights": {
            post: {
                tags: ["Analytics"], summary: "Generate or retrieve cached AI insights for an owned URL", security: [{ bearerAuth: [] }],
                parameters: [{ name: "urlId", in: "path", required: true, schema: { type: "string" } }],
                requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["period"], additionalProperties: false, properties: { period: { type: "string", enum: ["7d", "30d", "90d"] } } } } } },
                responses: {
                    200: { description: "Generated or cached analytics insights" }, 400: { description: "Invalid URL ID or period" },
                    401: { description: "Authentication required" }, 403: { description: "URL belongs to another user" },
                    404: { description: "URL not found" }, 422: { description: "No analytics data in selected period" },
                    502: { description: "AI provider returned an invalid response" }, 503: { description: "AI provider or insight persistence temporarily unavailable" },
                },
            },
        },
    },
};

module.exports = swaggerJSDoc({ definition, apis: [] });
