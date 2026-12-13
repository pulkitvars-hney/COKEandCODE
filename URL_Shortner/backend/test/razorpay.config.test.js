jest.mock("razorpay", () => jest.fn());

const loadConfig = () => {
    jest.resetModules();
    const Razorpay = require("razorpay");
    const { getRazorpay } = require("../src/config/razorpay");
    return { Razorpay, getRazorpay };
};

describe("Razorpay client configuration", () => {
    const originalKeyId = process.env.RAZORPAY_KEY_ID;
    const originalKeySecret = process.env.RAZORPAY_KEY_SECRET;

    beforeEach(() => {
        process.env.RAZORPAY_KEY_ID = "rzp_test_key";
        process.env.RAZORPAY_KEY_SECRET = "test-secret";
        jest.clearAllMocks();
    });

    afterAll(() => {
        if (originalKeyId === undefined) delete process.env.RAZORPAY_KEY_ID;
        else process.env.RAZORPAY_KEY_ID = originalKeyId;
        if (originalKeySecret === undefined) delete process.env.RAZORPAY_KEY_SECRET;
        else process.env.RAZORPAY_KEY_SECRET = originalKeySecret;
    });

    test("initializes the SDK with the expected credential mapping", () => {
        const { Razorpay, getRazorpay } = loadConfig();
        const client = { plans: {} };
        Razorpay.mockImplementation(() => client);

        expect(getRazorpay()).toBe(client);
        expect(Razorpay).toHaveBeenCalledWith({
            key_id: "rzp_test_key",
            key_secret: "test-secret",
        });
    });

    test("exports one reusable client instance", () => {
        const { Razorpay, getRazorpay } = loadConfig();
        Razorpay.mockImplementation(() => ({}));

        expect(getRazorpay()).toBe(getRazorpay());
        expect(Razorpay).toHaveBeenCalledTimes(1);
    });

    test.each(["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET"])("rejects missing %s without initializing or logging credentials", (name) => {
        delete process.env[name];
        const logSpy = jest.spyOn(console, "log").mockImplementation(() => {});
        const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
        const { Razorpay, getRazorpay } = loadConfig();

        expect(() => getRazorpay()).toThrow("Razorpay is not configured");
        expect(Razorpay).not.toHaveBeenCalled();
        expect(logSpy).not.toHaveBeenCalled();
        expect(errorSpy).not.toHaveBeenCalled();

        logSpy.mockRestore();
        errorSpy.mockRestore();
    });
});
