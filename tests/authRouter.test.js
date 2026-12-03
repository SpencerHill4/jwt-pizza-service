const request = require("supertest");
const app = require("../src/service");
const config = require("../src/config.js");
const { Role, createUser, login } = require("./testHelpers");

const testUser = {
  name: "pizza diner",
  email: `${Math.random().toString(36).substring(2, 12)}@test.com`,
  password: "a",
};
let testUserAuthToken;

beforeAll(async () => {
  const registerRes = await request(app).post("/api/auth").send(testUser);
  expect(registerRes.status).toBe(200);
  testUserAuthToken = registerRes.body.token;
  expectValidJwt(testUserAuthToken);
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
    expect.objectContaining({ message: "unknown user" }),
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

test("admin provisioning is disabled by default", async () => {
  const previousSetting = config.adminProvisioningEnabled;
  config.adminProvisioningEnabled = false;
  try {
    const response = await request(app).post("/api/auth/admin").send({
      name: "Replacement Admin",
      email: "replacement-admin@test.com",
      password: "strong-password",
    });

    expect(response.status).toBe(404);
  } finally {
    config.adminProvisioningEnabled = previousSetting;
  }
});

test("only an authenticated admin can provision an admin account", async () => {
  const previousSetting = config.adminProvisioningEnabled;
  config.adminProvisioningEnabled = true;
  try {
    const unauthorizedResponse = await request(app)
      .post("/api/auth/admin")
      .set("Authorization", `Bearer ${testUserAuthToken}`)
      .send({
        name: "Blocked Admin",
        email: "blocked-admin@test.com",
        password: "strong-password",
      });

    expect(unauthorizedResponse.status).toBe(403);

    const admin = await createUser(Role.Admin);
    const adminToken = await login(admin);
    const newAdmin = {
      name: "Replacement Admin",
      email: `${Math.random().toString(36).substring(2, 12)}@test.com`,
      password: "strong-password",
    };

    const response = await request(app)
      .post("/api/auth/admin")
      .set("Authorization", `Bearer ${adminToken}`)
      .send(newAdmin);

    expect(response.status).toBe(201);
    expect(response.body.user).toEqual(
      expect.objectContaining({
        name: newAdmin.name,
        email: newAdmin.email,
        roles: [{ role: Role.Admin }],
      }),
    );
    expect(response.body.user.password).toBeUndefined();
    expect(response.body.token).toMatch(
      /^[a-zA-Z0-9\-_]*\.[a-zA-Z0-9\-_]*\.[a-zA-Z0-9\-_]*$/,
    );

    const duplicateResponse = await request(app)
      .post("/api/auth/admin")
      .set("Authorization", `Bearer ${adminToken}`)
      .send(newAdmin);
    expect(duplicateResponse.status).toBe(409);

    const loginResponse = await request(app).put("/api/auth").send({
      email: newAdmin.email,
      password: newAdmin.password,
    });
    expect(loginResponse.status).toBe(200);
    expect(loginResponse.body.user.roles).toEqual([{ role: Role.Admin }]);
  } finally {
    config.adminProvisioningEnabled = previousSetting;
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
