const request = require("supertest");
const app = require("../src/app");
const Url = require("../src/models/url.models");
const Analytics = require("../src/models/analytic.model");
const Subscription = require("../src/models/subscription.model");
const { expireUrlService } = require("../src/services/shorturlhelper.service");
const User = require("../src/models/user.model");
const AnalyticDao = require("../src/DAo/analytic.DAO");
const jwt = require("jsonwebtoken");
const FREE_URL_LIMIT = parseInt(process.env.FREE_URL_LIMIT);
const user = {
    username: "url_test_user",
    email: "url-test@example.com",
    password: "Password@123",
};

const getCookie = (response, name) => {
    const cookie = response.headers["set-cookie"]?.find((value) => value.startsWith(`${name}=`));
    return cookie?.split(";")[0].split("=")[1];
};

const createAuthCookie = async (userData = user) => {
    await request(app).post("/api/auth/signup").send(userData);
    const login = await request(app).post("/api/auth/login").send({
        email: userData.email,
        password: userData.password,
    });
    return `accessToken=${getCookie(login, "accessToken")}`;
};

const createVerifiedProSubscription = async (cookie) => {
    const userId = jwt.decode(cookie.replace("accessToken=", ""))._id;
    await Subscription.updateMany({ userId, isCurrent: true }, { $set: { isCurrent: false } });
    const now = new Date();
    const currentPeriodEnd = new Date(Date.now() + 86_400_000);
    return Subscription.create({ userId, plan: "pro", billingInterval: "monthly", provider: "razorpay", status: "active", isCurrent: true, currentPeriodStart: now, currentPeriodEnd, entitledUntil: currentPeriodEnd });
};

describe("URL shortening API", () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    test("rejects URL creation without authentication", async () => {
        const response = await request(app)
            .post("/api/url/create")
            .send({ originalUrl: "https://example.com" });

        expect(response.statusCode).toBe(401);
    });

    test("creates a NanoID short URL when no alias is supplied", async () => {
        const cookie = await createAuthCookie();
        const response = await request(app)
            .post("/api/url/create")
            .set("Cookie", cookie)
            .send({ originalUrl: "https://example.com/article" });

        expect(response.statusCode).toBe(201);
        expect(response.body.shortUrl).toMatch(/\/api\/[A-Za-z0-9_-]{7}$/);
        const storedUrl = await Url.findOne();
        expect(storedUrl).toEqual(expect.objectContaining({
            expiresAt: expect.any(Date),
        }));
        expect(storedUrl.expiresAt.getTime()).toBeGreaterThan(Date.now());
    });

    test("stores and redirects a generated short URL", async () => {
        const cookie = await createAuthCookie();
        const createResponse = await request(app)
            .post("/api/url/create")
            .set("Cookie", cookie)
            .send({ originalUrl: "https://example.com/generated" });
        const shortCode = createResponse.body.shortUrl.split("/").pop();
        const storedUrl = await Url.findOne({ shortUrl: shortCode });

        expect(storedUrl).not.toBeNull();
        expect(storedUrl.originalUrl).toBe("https://example.com/generated");

        const redirectResponse = await request(app).get(`/api/${shortCode}`);
        expect(redirectResponse.statusCode).toBe(302);
        expect(redirectResponse.headers.location).toBe("https://example.com/generated");
    });

    test("creates a short URL with a custom alias", async () => {
        const cookie = await createAuthCookie();
        const response = await request(app)
            .post("/api/url/create")
            .set("Cookie", cookie)
            .send({ originalUrl: "https://example.com/article", alias: "my-link" });

        expect(response.statusCode).toBe(201);
        expect(response.body.shortUrl).toMatch(/\/api\/my-link$/);
        const storedUrl = await Url.findOne({ shortUrl: "my-link" });
        expect(storedUrl).toEqual(expect.objectContaining({
            originalUrl: "https://example.com/article",
            expiresAt: expect.any(Date),
        }));
        expect(storedUrl.expiresAt.getTime()).toBeGreaterThan(Date.now());
    });

    test("allows a user to create exactly seven active URLs and rejects an eighth", async () => {
        const cookie = await createAuthCookie();

        for (let index = 1; index <= 7; index += 1) {
            const response = await request(app)
                .post("/api/url/create")
                .set("Cookie", cookie)
                .send({ originalUrl: `https://example.com/active-${index}` });

            expect(response.statusCode).toBe(201);
        }

        expect(await Url.countDocuments()).toBe(7);

        const response = await request(app)
            .post("/api/url/create")
            .set("Cookie", cookie)
            .send({ originalUrl: "https://example.com/active-8" });

        expect(response.statusCode).toBe(403);
        expect(await Url.countDocuments()).toBe(7);
    });

    test("Pro user is not subject to the Free 7-URL limit", async () => {
        const cookie = await createAuthCookie();
        await createVerifiedProSubscription(cookie);

        for (let index = 1; index <= 8; index += 1) {
            const response = await request(app)
                .post("/api/url/create")
                .set("Cookie", cookie)
                .send({ originalUrl: `https://example.com/pro-${index}` });

            expect(response.statusCode).toBe(201);
        }

        expect(await Url.countDocuments()).toBe(8);
    });

    test("does not count expired URLs toward a user's active URL limit", async () => {
        const cookie = await createAuthCookie();

        for (let index = 1; index <= 7; index += 1) {
            await request(app)
                .post("/api/url/create")
                .set("Cookie", cookie)
                .send({ originalUrl: `https://example.com/expiring-${index}` });
        }

        const urlToExpire = await Url.findOne({ shortUrl: { $exists: true } });
        await Url.updateOne(
            { _id: urlToExpire._id },
            { $set: { expiresAt: new Date(Date.now() - 1_000) } }
        );
        // Run the actual expiration flow.
        await expireUrlService(urlToExpire._id);
        const response = await request(app)
            .post("/api/url/create")
            .set("Cookie", cookie)
            .send({ originalUrl: "https://example.com/replacement" });

        expect(response.statusCode).toBe(201);
        expect(await Url.countDocuments()).toBe(8);
    });

    test("deleting an active URL frees a slot in the Free cap", async () => {
        const cookie = await createAuthCookie();

        for (let index = 1; index <= 7; index += 1) {
            await request(app)
                .post("/api/url/create")
                .set("Cookie", cookie)
                .send({ originalUrl: `https://example.com/cap-${index}`, alias: `cap-${index}` });
        }
        expect(await Url.countDocuments()).toBe(7);

        const toDelete = await Url.findOne({ shortUrl: "cap-1" });
        await request(app)
            .delete(`/api/url/${toDelete._id}`)
            .set("Cookie", cookie);
        // expect(await Url.countDocuments()).toBe(6);

        const response = await request(app)
            .post("/api/url/create")
            .set("Cookie", cookie)
            .send({
                originalUrl: "https://example.com/cap-new",
                alias: "cap-new"
            });
        const deletedUrl = await Url.findById(toDelete._id);

        expect(deletedUrl).not.toBeNull();
        expect(deletedUrl.status).toBe("deleted");
        expect(response.statusCode).toBe(201);
        // expect(await Url.countDocuments()).toBe(8);
        //  expect((await User.findOne({ email: TEST_EMAIL })).activeFreeUrlCount).toBe(7);
    });

    test("Pro URL creation stores correct metadata in the database", async () => {
        const cookie = await createAuthCookie();
        const proSub = await createVerifiedProSubscription(cookie);

        const createResponse = await request(app)
            .post("/api/url/create")
            .set("Cookie", cookie)
            .send({ originalUrl: "https://example.com/pro-created" });
        expect(createResponse.statusCode).toBe(201);

        const storedUrl = await Url.findOne({ originalUrl: "https://example.com/pro-created" });
        expect(storedUrl.plan).toBe("pro");
        expect(String(storedUrl.subscriptionId)).toBe(String(proSub._id));

        const expectedExpiry = new Date(proSub.currentPeriodEnd);
        expectedExpiry.setDate(expectedExpiry.getDate() + 3);
        expect(storedUrl.expiresAt.getTime()).toBe(expectedExpiry.getTime());

        expect(storedUrl.originalUrl).toBe("https://example.com/pro-created");
    });

    test.each([
        [{}, "originalUrl is required"],
        [{ originalUrl: "not-a-url" }, "invalid URL"],
        [{ originalUrl: "ftp://example.com" }, "unsupported protocol"],
        [{ originalUrl: "https://example.com", alias: "bad alias" }, "invalid alias"],
        [{ originalUrl: "https://example.com", alias: "ab" }, "short alias"],
    ])("rejects %s (%s)", async (body) => {
        const cookie = await createAuthCookie();
        const response = await request(app)
            .post("/api/url/create")
            .set("Cookie", cookie)
            .send(body);

        expect(response.statusCode).toBe(400);
    });

    test("rejects a reserved alias", async () => {
        const cookie = await createAuthCookie();
        const response = await request(app)
            .post("/api/url/create")
            .set("Cookie", cookie)
            .send({ originalUrl: "https://example.com", alias: "api" });

        expect(response.statusCode).toBe(400);
    });

    test("rejects a duplicate custom alias", async () => {
        const cookie = await createAuthCookie();
        const body = { originalUrl: "https://example.com/one", alias: "same-link" };
        await request(app).post("/api/url/create").set("Cookie", cookie).send(body);

        const response = await request(app)
            .post("/api/url/create")
            .set("Cookie", cookie)
            .send({ originalUrl: "https://example.com/two", alias: "same-link" });

        expect(response.statusCode).toBe(409);
    });

    test("only one of two users can claim an alias concurrently", async () => {
        const userACookie = await createAuthCookie();
        const userBCookie = await createAuthCookie({
            username: "alias_race_b",
            email: "alias-race-b@example.com",
            password: "Password@123",
        });
        const payload = { originalUrl: "https://example.com/race", alias: "race-alias" };

        const [responseA, responseB] = await Promise.all([
            request(app).post("/api/url/create").set("Cookie", userACookie).send(payload),
            request(app).post("/api/url/create").set("Cookie", userBCookie).send(payload),
        ]);
        const statuses = [responseA.statusCode, responseB.statusCode].sort((a, b) => a - b);

        expect(statuses).toEqual([201, 409]);
        expect(await Url.countDocuments({ shortUrl: "race-alias" })).toBe(1);
    });

    test("only one of two same-user requests can claim an alias concurrently", async () => {
        const cookie = await createAuthCookie();
        const payload = { originalUrl: "https://example.com/same-race", alias: "same-race-alias" };

        const [responseA, responseB] = await Promise.all([
            request(app).post("/api/url/create").set("Cookie", cookie).send(payload),
            request(app).post("/api/url/create").set("Cookie", cookie).send(payload),
        ]);
        const statuses = [responseA.statusCode, responseB.statusCode].sort((a, b) => a - b);

        expect(statuses).toEqual([201, 409]);
        expect(await Url.countDocuments({ shortUrl: "same-race-alias" })).toBe(1);
    });

    test("reuses an existing generated URL for the same user and destination", async () => {
        const cookie = await createAuthCookie();
        const body = { originalUrl: "https://example.com/same" };
        const first = await request(app).post("/api/url/create").set("Cookie", cookie).send(body);
        const second = await request(app).post("/api/url/create").set("Cookie", cookie).send(body);

        expect(first.statusCode).toBe(201);
        expect(second.statusCode).toBe(201);
        expect(second.body.shortUrl).toBe(first.body.shortUrl);
        expect(await Url.countDocuments()).toBe(1);
    });

    test("does not reuse a URL across different users for the same destination", async () => {
        const cookieA = await createAuthCookie();
        const body = { originalUrl: "https://example.com/shared-dest" };
        const first = await request(app).post("/api/url/create").set("Cookie", cookieA).send(body);
        expect(first.statusCode).toBe(201);

        const cookieB = await createAuthCookie({
            username: "reuse_other_user",
            email: "reuse-other@example.com",
            password: "Password@123",
        });
        const second = await request(app).post("/api/url/create").set("Cookie", cookieB).send(body);
        expect(second.statusCode).toBe(201);
        expect(second.body.shortUrl).not.toBe(first.body.shortUrl);
        expect(await Url.countDocuments()).toBe(2);
    });

    test("lists the authenticated user's URLs", async () => {
        const cookie = await createAuthCookie();
        await request(app)
            .post("/api/url/create")
            .set("Cookie", cookie)
            .send({ originalUrl: "https://example.com/listed", alias: "listed-link" });

        const response = await request(app)
            .get("/api/url/myurls")
            .set("Cookie", cookie);

        expect(response.statusCode).toBe(200);
        expect(response.body.data).toHaveLength(1);
        expect(response.body.data[0].shortCode).toBe("listed-link");
    });

    test("allows the owner to delete a URL", async () => {
        const cookie = await createAuthCookie();
        await request(app)
            .post("/api/url/create")
            .set("Cookie", cookie)
            .send({ originalUrl: "https://example.com/delete", alias: "delete-me" });
        const storedUrl = await Url.findOne({ shortUrl: "delete-me" });

        const response = await request(app)
            .delete(`/api/url/${storedUrl._id}`)
            .set("Cookie", cookie);
        expect(response.statusCode).toBe(200);
        const deletedUrl = await Url.findById(storedUrl._id);

        expect(deletedUrl).not.toBeNull();
        expect(deletedUrl.status).toBe("deleted");
    });

    test("redirects a custom alias to its original URL", async () => {
        const cookie = await createAuthCookie();
        await request(app)
            .post("/api/url/create")
            .set("Cookie", cookie)
            .send({ originalUrl: "https://example.com/redirect-target", alias: "redirect-me" });

        const response = await request(app).get("/api/redirect-me");

        expect(response.statusCode).toBe(302);
        expect(response.headers.location).toBe("https://example.com/redirect-target");
    });

    test("does not redirect an expired short URL", async () => {
        const cookie = await createAuthCookie();
        await request(app)
            .post("/api/url/create")
            .set("Cookie", cookie)
            .send({ originalUrl: "https://example.com/expired", alias: "expired-link" });
        await Url.updateOne(
            { shortUrl: "expired-link" },
            { $set: { expiresAt: new Date(Date.now() - 1_000) } }
        );

        const response = await request(app).get("/api/expired-link");

        expect(response.statusCode).toBe(404);
    });

    test("returns 404 for a nonexistent alias", async () => {
        const response = await request(app).get("/api/does-not-exist");
        expect(response.statusCode).toBe(404);
    });

    test("prevents another user from deleting an owned URL", async () => {
        const ownerCookie = await createAuthCookie();
        await request(app)
            .post("/api/url/create")
            .set("Cookie", ownerCookie)
            .send({ originalUrl: "https://example.com/private", alias: "private-link" });
        const storedUrl = await Url.findOne({ shortUrl: "private-link" });

        const otherUserCookie = await createAuthCookie({
            username: "another_url_user",
            email: "another-url@example.com",
            password: "Password@123",
        });
        const response = await request(app)
            .delete(`/api/url/${storedUrl._id}`)
            .set("Cookie", otherUserCookie);

        expect(response.statusCode).toBe(403);
    });

    test("records an analytics click when a short URL redirects", async () => {
        const cookie = await createAuthCookie();
        await request(app)
            .post("/api/url/create")
            .set("Cookie", cookie)
            .send({ originalUrl: "https://example.com/analytics", alias: "analytics-link" });

        const redirectResponse = await request(app).get("/api/analytics-link");
        const storedUrl = await Url.findOne({ shortUrl: "analytics-link" });

        expect(redirectResponse.statusCode).toBe(302);
        expect(storedUrl.clicks).toBe(1);
        expect(await Analytics.countDocuments({ urlId: storedUrl._id })).toBe(1);
    });

    test("redirects successfully even when analytics recording fails", async () => {
        const cookie = await createAuthCookie();
        await request(app)
            .post("/api/url/create")
            .set("Cookie", cookie)
            .send({ originalUrl: "https://example.com/analytics-down", alias: "analytics-down" });

        const spy = jest.spyOn(AnalyticDao, "createAnalytic");
        spy.mockRejectedValueOnce(new Error("analytics database unavailable"));

        const redirectResponse = await request(app).get("/api/analytics-down");
        const storedUrl = await Url.findOne({ shortUrl: "analytics-down" });

        expect(redirectResponse.statusCode).toBe(302);
        expect(redirectResponse.headers.location).toBe("https://example.com/analytics-down");
        expect(storedUrl.clicks).toBe(1);
        expect(await Analytics.countDocuments({ urlId: storedUrl._id })).toBe(0);
    });

    test("does not record a click when an expired short URL is requested", async () => {
        const cookie = await createAuthCookie();
        await request(app)
            .post("/api/url/create")
            .set("Cookie", cookie)
            .send({ originalUrl: "https://example.com/expired-analytics", alias: "expired-analytics" });
        const storedUrl = await Url.findOne({ shortUrl: "expired-analytics" });
        await Url.updateOne(
            { _id: storedUrl._id },
            { $set: { expiresAt: new Date(Date.now() - 1_000) } }
        );

        const response = await request(app).get("/api/expired-analytics");
        const unchangedUrl = await Url.findById(storedUrl._id);

        expect(response.statusCode).toBe(404);
        expect(unchangedUrl.clicks).toBe(0);
        expect(await Analytics.countDocuments({ urlId: storedUrl._id })).toBe(0);
    });

    test("concurrent expiry of the same Free URL releases the slot exactly once ", async () => {
        const cookie = await createAuthCookie();
        const createResponse = await request(app)
            .post("/api/url/create")
            .set("Cookie", cookie)
            .send({
                originalUrl: "https://example.com/concurrent-expiry",
                alias: "concurrent-expiry"
            });
        expect(createResponse.statusCode).toBe(201);

        const url = await Url.findOne({
            shortUrl: "concurrent-expiry"
        });

        await Url.updateOne(
            { _id: url._id },
            {
                $set: {
                    expiresAt: new Date(Date.now() - 1000)
                }
            }
        );
        // Two workers try to expire the same URL simultaneously
        const results = await Promise.all([
            expireUrlService(url._id),
            expireUrlService(url._id),
        ]);

        // Exactly one call should perform the state transition
        expect(results.filter(Boolean)).toHaveLength(1);
        expect(results.filter(result => result === null)).toHaveLength(1);

        const expiredUrl = await Url.findById(url._id);

        expect(expiredUrl.status).toBe("expired");

        // Most important assertion:
        // counter decreased exactly once
        const usser = await User.findOne({
            email: user.email
        });

        expect(usser.activeFreeUrlCount).toBe(0);

    })

    test("checking that 2 simultaneous request do not increse the counter more then the limit", async () => {
        const cookie = await createAuthCookie();

        for (let i = 1; i < FREE_URL_LIMIT; i += 1) {
            await request(app)
                .post("/api/url/create")
                .set("Cookie", cookie)
                .send({
                    originalUrl: `https://example.com/cap-${i}`,
                    alias: `cap-${i}`,
                })
        }
        expect(await Url.countDocuments()).toBe(FREE_URL_LIMIT - 1);

        // two request will compete for the final slot 

        const result = await Promise.all([
            request(app)
                .post("/api/url/create")
                .set("Cookie", cookie)
                .send({
                    originalUrl: "https://example.com/concurrent-1",
                    alias: "concurrent-1",
                }),

            request(app)
                .post("/api/url/create")
                .set("Cookie", cookie)
                .send({
                    originalUrl: "https://example.com/concurrent-2",
                    alias: "concurrent-2",
                })
        ])
        // console.log("TEST REACHED");
        // console.log(result.length);
        // console.log(result[0].statusCode);
        // console.log(result[1].statusCode);

        expect(true).toBe(true);
         console.log("RESULTS:", result.map(r => r.statusCode));
        // exactly one gets the final slot 
                 const successful=result.filter(
                    (response)=> response.statusCode===201
                 )
                 const rejected=result.filter(
                    (response)=>response.statusCode===403
                 );
                 console.log(result.map((response) => ({
            status: response.statusCode,
            body: response.body
        })));
         expect(successful).toHaveLength(1);
         expect(rejected).toHaveLength(1);

        expect(await Url.countDocuments()).toBe(FREE_URL_LIMIT);
    })
});
