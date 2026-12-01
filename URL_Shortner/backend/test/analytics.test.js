const request = require("supertest");
const app = require("../src/app");
const Url = require("../src/models/url.models");
const Analytics = require("../src/models/analytic.model");

const user = {
    username: "analytics_test_user",
    email: "analytics-test@example.com",
    password: "Password@123",
};

const getCookie = (response, name) => {
    const cookie = response.headers["set-cookie"]?.find((value) => value.startsWith(`${name}=`));
    return cookie?.split(";")[0].split("=")[1];
};

const createUserCookie = async (userData = user) => {
    await request(app).post("/api/auth/signup").send(userData);
    const login = await request(app).post("/api/auth/login").send({
        email: userData.email,
        password: userData.password,
    });
    return `accessToken=${getCookie(login, "accessToken")}`;
};

const createTrackedUrl = async (cookie) => {
    await request(app)
        .post("/api/url/create")
        .set("Cookie", cookie)
        .send({ originalUrl: "https://example.com/analytics-target", alias: "analytics-target" });
    return Url.findOne({ shortUrl: "analytics-target" });
};

describe("Analytics API", () => {
    test("returns overview analytics for an owned URL", async () => {
        const cookie = await createUserCookie();
        const url = await createTrackedUrl(cookie);
        await request(app).get("/api/analytics-target");

        const response = await request(app)
            .get(`/api/analytics/${url._id}/overview`)
            .set("Cookie", cookie);

        expect(response.statusCode).toBe(200);
        expect(response.body.data.totalClicks).toBe(1);
        expect(response.body.data.timeline).toEqual(expect.any(Array));
    });

    test("returns recent clicks for an owned URL", async () => {
        const cookie = await createUserCookie();
        const url = await createTrackedUrl(cookie);
        await request(app).get("/api/analytics-target");

        const response = await request(app)
            .get(`/api/analytics/${url._id}/recent?limit=10`)
            .set("Cookie", cookie);

        expect(response.statusCode).toBe(200);
        expect(response.body.data).toHaveLength(1);
        expect(response.body.data[0]).toEqual(expect.objectContaining({
            browser: expect.any(String),
            os: expect.any(String),
        }));
    });

    test("records Brave when its browser-brand client hint is present", async () => {
        const cookie = await createUserCookie();
        await createTrackedUrl(cookie);

        await request(app)
            .get("/api/analytics-target")
            .set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36")
            .set("Sec-CH-UA", '"Brave";v="142", "Chromium";v="142", "Not_A Brand";v="99"')
            .redirects(0);

        const click = await Analytics.findOne({});

        expect(click.browser).toBe("Brave");
    });

    test("rejects analytics access for another user", async () => {
        const ownerCookie = await createUserCookie();
        const url = await createTrackedUrl(ownerCookie);
        const otherCookie = await createUserCookie({
            username: "analytics_other_user",
            email: "analytics-other@example.com",
            password: "Password@123",
        });

        const response = await request(app)
            .get(`/api/analytics/${url._id}/overview`)
            .set("Cookie", otherCookie);

        expect(response.statusCode).toBe(403);
    });

    test("returns timeline grouped by the specified interval", async () => {
        const cookie = await createUserCookie();
        const url = await createTrackedUrl(cookie);
        await request(app).get("/api/analytics-target");

        for (const interval of ["day", "week", "month", "year"]) {
            const response = await request(app)
                .get(`/api/analytics/${url._id}/overview?interval=${interval}`)
                .set("Cookie", cookie);

            expect(response.statusCode).toBe(200);
            expect(response.body.data.timeline).toEqual(expect.any(Array));
            expect(response.body.data.timeline.length).toBeGreaterThanOrEqual(1);
        }
    });
});
