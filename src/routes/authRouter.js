const express = require('express');
const jwt = require('jsonwebtoken');
const config = require('../config.js');
const { StatusCodeError, asyncHandler } = require('../endpointHelper.js');
const { DB, Role } = require('../database/database.js');
const {
  trackAuthenticationAttempt,
  removeActiveUser,
} = require('../metrics.js');

const authRouter = express.Router();

authRouter.docs = [
  {
    method: 'POST',
    path: '/api/auth',
    description: 'Register a new user',
    example: `curl -X POST localhost:3000/api/auth -d '{"name":"pizza diner", "email":"d@jwt.com", "password":"diner"}' -H 'Content-Type: application/json'`,
    response: { user: { id: 2, name: 'pizza diner', email: 'd@jwt.com', roles: [{ role: 'diner' }] }, token: 'tttttt' },
  },
  {
    method: 'PUT',
    path: '/api/auth',
    description: 'Login existing user',
    example: `curl -X PUT localhost:3000/api/auth -d '{"email":"a@jwt.com", "password":"admin"}' -H 'Content-Type: application/json'`,
    response: { user: { id: 1, name: '常用名字', email: 'a@jwt.com', roles: [{ role: 'admin' }] }, token: 'tttttt' },
  },
  {
    method: 'POST',
    path: '/api/auth/admin',
    requiresAuth: true,
    description: 'Temporarily provision an administrator when ADMIN_PROVISIONING_ENABLED=true',
    example: `curl -X POST localhost:3000/api/auth/admin -H 'Content-Type: application/json' -H 'Authorization: Bearer tttttt' -d '{"name":"Replacement Admin","email":"new-admin@jwt.com","password":"<strong-unique-password>"}'`,
    response: { user: { id: 2, name: 'Replacement Admin', email: 'new-admin@jwt.com', roles: [{ role: 'admin' }] }, token: 'tttttt' },
  },
  {
    method: 'DELETE',
    path: '/api/auth',
    requiresAuth: true,
    description: 'Logout a user',
    example: `curl -X DELETE localhost:3000/api/auth -H 'Authorization: Bearer tttttt'`,
    response: { message: 'logout successful' },
  },
];

async function setAuthUser(req, res, next) {
  const token = readAuthToken(req);
  if (token) {
    try {
      if (await DB.isLoggedIn(token)) {
        // Check the database to make sure the token is valid.
        req.user = jwt.verify(token, config.jwtSecret);
        req.user.isRole = (role) => !!req.user.roles.find((r) => r.role === role);
      }
    } catch {
      req.user = null;
    }
  }
  next();
}

// Authenticate token
authRouter.authenticateToken = (req, res, next) => {
  if (!req.user) {
    return res.status(401).send({ message: 'unauthorized' });
  }
  next();
};

// register
authRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const { name, email, password } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ message: 'name, email, and password are required' });
    }
    const user = await DB.addUser({ name, email, password, roles: [{ role: Role.Diner }] });
    const auth = await setAuth(user);
    res.json({ user: user, token: auth });
  })
);

// Temporary administrator provisioning, disabled unless explicitly enabled in the environment.
authRouter.post(
  '/admin',
  (req, res, next) => {
    if (!config.adminProvisioningEnabled) {
      return res.sendStatus(404);
    }
    next();
  },
  authRouter.authenticateToken,
  asyncHandler(async (req, res) => {
    if (!req.user.isRole(Role.Admin)) {
      throw new StatusCodeError('unauthorized', 403);
    }

    const { name, email, password } = req.body;
    if (![name, email, password].every((value) => typeof value === 'string' && value.length > 0)) {
      throw new StatusCodeError('name, email, and password are required', 400);
    }

    const user = await DB.addUser({ name, email, password, roles: [{ role: Role.Admin }] });
    const token = await setAuth(user);
    res.status(201).json({ user, token });
  })
);

// login
authRouter.put(
  '/',
  asyncHandler(async (req, res) => {
    try {
      const { email, password } = req.body;
      const user = await DB.getUser(email, password);
      const auth = await setAuth(user);
      trackAuthenticationAttempt(true);
      res.json({ user: user, token: auth });
    } catch (error) {
      trackAuthenticationAttempt(false);
      throw error;
    }
  })
);

// logout
authRouter.delete(
  '/',
  authRouter.authenticateToken,
  asyncHandler(async (req, res) => {
    await clearAuth(req);
    removeActiveUser(req.user.id);
    res.json({ message: 'logout successful' });
  })
);

async function setAuth(user) {
  const token = jwt.sign(user, config.jwtSecret);
  await DB.loginUser(user.id, token);
  return token;
}

async function clearAuth(req) {
  const token = readAuthToken(req);
  if (token) {
    await DB.logoutUser(token);
  }
}

function readAuthToken(req) {
  const authHeader = req.headers.authorization;
  if (authHeader) {
    return authHeader.split(' ')[1];
  }
  return null;
}

module.exports = { authRouter, setAuthUser, setAuth };
