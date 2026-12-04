const request = require("supertest");
const app = require("../src/service");
const { DB } = require("../src/database/database.js");

const testUser = {
  name: "pizza diner",
  email: `${Math.random().toString(36).substring(2, 12)}@test.com`,
  password: "a",
};

beforeAll(async () => {
  const registerRes = await request(app).post("/api/auth").send(testUser);
  expect(registerRes.status).toBe(200);
  expectValidJwt(registerRes.body.token);
});

test("login", async () => {
  const loginRes = await request(app).put("/api/auth").send(testUser);
  expect(loginRes.status).toBe(200);
  expectValidJwt(loginRes.body.token);

  const expectedUser = { ...testUser, roles: [{ role: "diner" }] };
  delete expectedUser.password;
  expect(loginRes.body.user).toMatchObject(expectedUser);
});

test("rejects registration when required fields are missing", async () => {
  const registerRes = await request(app)
    .post("/api/auth")
    .send({ email: "missing-name@test.com", password: "password" });

  expect(registerRes.status).toBe(400);
  expect(registerRes.body).toEqual({
    message: "name, email, and password are required",
  });
});

test("rejects login with unknown credentials", async () => {
  const loginRes = await request(app)
    .put("/api/auth")
    .send({ email: testUser.email, password: "wrong password" });

  expect(loginRes.status).toBe(404);
  expect(loginRes.body).toEqual(
    { message: "unknown user" },
  );
});

test("rejects login with an empty password", async () => {
  const loginRes = await request(app)
    .put("/api/auth")
    .send({ email: testUser.email, password: "" });

  expect(loginRes.status).toBe(404);
  expect(loginRes.body).toEqual(
    expect.objectContaining({ message: "unknown user" }),
  );
});

test("rejects login when the password is missing", async () => {
  const loginRes = await request(app)
    .put("/api/auth")
    .send({ email: testUser.email });

  expect(loginRes.status).toBe(404);
  expect(loginRes.body).toEqual(
    expect.objectContaining({ message: "unknown user" }),
  );
});

test("does not expose internal error details", async () => {
  const getUser = jest
    .spyOn(DB, "getUser")
    .mockRejectedValue(new Error("sensitive database failure details"));

  try {
    const loginRes = await request(app)
      .put("/api/auth")
      .send({ email: "internal-error@test.com", password: "password" });

    expect(loginRes.status).toBe(500);
    expect(loginRes.body).toEqual({ message: "internal server error" });
  } finally {
    getUser.mockRestore();
  }
});

test("logs out an authenticated user", async () => {
  const loginRes = await request(app).put("/api/auth").send(testUser);
  expect(loginRes.status).toBe(200);
  const authToken = loginRes.body.token;
  expectValidJwt(authToken);

  const logoutRes = await request(app)
    .delete("/api/auth")
    .set("Authorization", `Bearer ${authToken}`);

  expect(logoutRes.status).toBe(200);
  expect(logoutRes.body).toEqual({ message: "logout successful" });

  const ordersRes = await request(app)
    .get("/api/order")
    .set("Authorization", `Bearer ${authToken}`);

  expect(ordersRes.status).toBe(401);
  expect(ordersRes.body).toEqual({ message: "unauthorized" });
});

function expectValidJwt(potentialJwt) {
  expect(potentialJwt).toMatch(
    /^[a-zA-Z0-9\-_]*\.[a-zA-Z0-9\-_]*\.[a-zA-Z0-9\-_]*$/,
  );
}
