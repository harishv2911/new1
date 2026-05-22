const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const http = require('http');
const crypto = require('crypto');
const { Server } = require('socket.io');
const path = require('path');
const { OAuth2Client } = require('google-auth-library');

const HELPER_HOSTEL_OPTIONS = [
  'Mens Hostel A', 'Mens Hostel B', 'Mens Hostel C', 'Mens Hostel D',
  'Mens Hostel E', 'Mens Hostel F', 'Mens Hostel G', 'Mens Hostel H',
  'Mens Hostel J', 'Mens Hostel K', 'Mens Hostel L', 'Mens Hostel M',
  'Mens Hostel N', 'Mens Hostel P', 'Mens Hostel Q', 'Mens Hostel R',
  'Mens Hostel S', 'Mens Hostel T',
  'Ladies Hostel A', 'Ladies Hostel B', 'Ladies Hostel C', 'Ladies Hostel D',
  'Ladies Hostel E', 'Ladies Hostel F', 'Ladies Hostel G', 'Ladies Hostel H',
  'Ladies Hostel J', 'Ladies Hostel K', 'Ladies Hostel L'
];

const BUILDING_OPTIONS = [
  'MB', 'TT', 'CV', 'LH', 'GH', 'SH',
  ...HELPER_HOSTEL_OPTIONS,
  'Main Gate', '1A Gate', 'Main Building', 'CDMM Building',
  'SMV Building', 'MGR Library', 'Nescafe (Behind Library)',
  'Aavin', 'Ganga Xerox', 'Allmart Gate', 'Greenos',
  'Foodys', 'Technology Tower', 'Silver Jubilee Tower',
  'SJT Annexe', 'Pearl Research Park', 'PRP Annexe',
  'Gandhi Block', 'SJT Foodys', 'Foodcy Foodmall',
  'VAIAL Entrance', 'Dominos', 'SJT Nescafe',
  'Balaji Stores', 'Amul', 'Samsung', 'Woodys'
];

const TASK_CATEGORIES = ['food', 'printouts', 'library', 'package', 'medical', 'grocery', 'other'];
const TASK_STATUSES = ['open', 'assigned', 'in-progress', 'awaiting-confirmation', 'completed', 'cancelled'];
const MAX_TASK_AMOUNT = 10000;
const MAX_MESSAGE_LENGTH = 1000;
const MAX_PASSWORD_LENGTH = 200;
const MIN_PASSWORD_LENGTH = 10;
const AUTH_WINDOW_MS = 15 * 60 * 1000;
const AUTH_MAX_ATTEMPTS = 10;
const MUTATION_WINDOW_MS = 60 * 1000;
const MUTATION_MAX_ATTEMPTS = 120;
const SOCKET_MESSAGE_WINDOW_MS = 10 * 1000;
const SOCKET_MESSAGE_MAX_ATTEMPTS = 20;
const PASSWORD_RESET_WINDOW_MS = 15 * 60 * 1000;

const googleClientCache = new Map();

function parseBoolean(value) {
  if (typeof value !== 'string') {
    return false;
  }

  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}

function buildConfig(overrides = {}) {
  const jwtSecret = overrides.jwtSecret || process.env.JWT_SECRET;

  if (!jwtSecret) {
    throw new Error('JWT_SECRET is required');
  }

  return {
    jwtSecret,
    port: Object.prototype.hasOwnProperty.call(overrides, 'port')
      ? overrides.port
      : (process.env.PORT ? Number(process.env.PORT) : 3000),
    mongoUri: overrides.mongoUri || process.env.MONGODB_URI || 'mongodb://localhost:27017/campus_assist',
    jwtExpiresIn: overrides.jwtExpiresIn || process.env.JWT_EXPIRES_IN || '12h',
    googleClientId: Object.prototype.hasOwnProperty.call(overrides, 'googleClientId')
      ? overrides.googleClientId
      : (process.env.GOOGLE_CLIENT_ID || ''),
    googleVerifier: typeof overrides.googleVerifier === 'function'
      ? overrides.googleVerifier
      : null
  };
}

function normalizeAmount(value, label, maxValue) {
  const amount = Number(value);

  if (!Number.isFinite(amount)) {
    throw new Error(`${label} must be a valid number`);
  }

  if (amount <= 0) {
    throw new Error(`${label} must be greater than 0`);
  }

  if (amount > maxValue) {
    throw new Error(`${label} cannot exceed ${maxValue}`);
  }

  return Math.round(amount * 100) / 100;
}

function normalizeString(value, label, maxLength = 500) {
  if (typeof value !== 'string') {
    throw new Error(`${label} is required`);
  }

  const trimmed = value.trim();

  if (!trimmed) {
    throw new Error(`${label} is required`);
  }

  if (trimmed.length > maxLength) {
    throw new Error(`${label} cannot exceed ${maxLength} characters`);
  }

  return trimmed;
}

function parseOptionalDate(value) {
  if (!value) {
    return null;
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error('Deadline must be a valid date');
  }

  return date;
}

function validatePassword(value) {
  const password = normalizeString(value, 'Password', MAX_PASSWORD_LENGTH);

  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters long`);
  }

  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) {
    throw new Error('Password must include uppercase, lowercase, and numeric characters');
  }

  return password;
}

function validatePhone(value) {
  const phone = normalizeString(value, 'Phone', 20);

  if (!/^[0-9]{10,15}$/.test(phone)) {
    throw new Error('Phone must contain 10 to 15 digits');
  }

  return phone;
}

function validateRegistrationNumber(value) {
  const regNumber = normalizeString(value, 'Registration number', 50);

  if (!/^[A-Za-z0-9-]+$/.test(regNumber)) {
    throw new Error('Registration number must be alphanumeric');
  }

  return regNumber;
}

function toObjectIdValue(value) {
  return value && typeof value.toString === 'function' ? value.toString() : String(value);
}

function serializeUser(user) {
  const helperWorkSpot = user.helperWorkSpot || user.building;

  return {
    id: toObjectIdValue(user._id),
    name: user.name,
    email: user.email,
    points: Number(user.points || 0),
    rating: Number(user.rating || 0),
    totalRatings: Number(user.totalRatings || 0),
    tasksCompleted: Number(user.tasksCompleted || 0),
    tasksHelped: Number(user.tasksHelped || 0),
    building: user.building,
    helperWorkSpot,
    gender: user.gender,
    phone: user.phone,
    regNumber: user.regNumber,
    authProvider: user.authProvider || 'local',
    createdAt: user.createdAt
  };
}

function authPayload(user, config, token) {
  const payload = {
    user: serializeUser(user),
    config: {
      googleAuthEnabled: Boolean(config.googleClientId),
      googleClientId: config.googleClientId || ''
    }
  };

  if (token) {
    payload.token = token;
  }

  return payload;
}

function getGoogleClient(googleClientId) {
  if (!googleClientCache.has(googleClientId)) {
    googleClientCache.set(googleClientId, new OAuth2Client(googleClientId));
  }

  return googleClientCache.get(googleClientId);
}

async function verifyGoogleCredential(credential, config) {
  if (!config.googleClientId) {
    throw new Error('Google sign-in is not configured');
  }

  if (typeof config.googleVerifier === 'function') {
    return config.googleVerifier(credential, config);
  }

  const client = getGoogleClient(config.googleClientId);
  const ticket = await client.verifyIdToken({
    idToken: credential,
    audience: config.googleClientId
  });
  const payload = ticket.getPayload();

  if (!payload) {
    throw new Error('Invalid Google credential');
  }

  return payload;
}

function signAuthToken(userId, config) {
  return jwt.sign(
    { userId },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn }
  );
}

function getTokenFromHeader(headerValue) {
  if (!headerValue || typeof headerValue !== 'string') {
    return null;
  }

  if (!headerValue.startsWith('Bearer ')) {
    return null;
  }

  return headerValue.slice('Bearer '.length).trim();
}

async function connectDatabase(mongoUri) {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  if (mongoose.connection.readyState === 2) {
    await mongoose.connection.asPromise();
    return mongoose.connection;
  }

  await mongoose.connect(mongoUri);
  return mongoose.connection;
}

async function disconnectDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
    validate: {
      validator(value) {
        return /^[a-zA-Z0-9._%+-]+@vitstudent\.ac\.in$/.test(value);
      },
      message: 'Must be a valid VIT student email address (@vitstudent.ac.in)'
    }
  },
  password: { type: String },
  regNumber: { type: String, required: true, unique: true, trim: true },
  phone: { type: String, required: true, trim: true },
  gender: { type: String, enum: ['male', 'female', 'other'] },
  building: {
    type: String,
    enum: BUILDING_OPTIONS,
    required: true
  },
  helperWorkSpot: {
    type: String,
    enum: BUILDING_OPTIONS
  },
  location: { type: String },
  destination: { type: String },
  points: { type: Number, default: 0 },
  rating: { type: Number, default: 0 },
  totalRatings: { type: Number, default: 0 },
  tasksCompleted: { type: Number, default: 0 },
  tasksHelped: { type: Number, default: 0 },
  authProvider: { type: String, enum: ['local', 'google'], default: 'local' },
  googleId: { type: String, unique: true, sparse: true },
  passwordResetTokenHash: { type: String },
  passwordResetExpiresAt: { type: Date },
  isVerified: { type: Boolean, default: true },
  createdAt: { type: Date, default: Date.now }
});

const taskSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  description: { type: String, required: true, trim: true },
  category: {
    type: String,
    enum: TASK_CATEGORIES,
    required: true
  },
  requesterId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  helperId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  location: { type: String, required: true, trim: true },
  destination: { type: String, required: true, trim: true },
  estimatedAmount: { type: Number, required: true },
  status: {
    type: String,
    enum: TASK_STATUSES,
    default: 'open'
  },
  timeDeadline: { type: Date },
  requesterRating: { type: Number, min: 1, max: 5 },
  helperRating: { type: Number, min: 1, max: 5 },
  requesterFeedback: String,
  helperFeedback: String,
  cancelReason: { type: String },
  createdAt: { type: Date, default: Date.now },
  completedAt: Date
});

const chatSchema = new mongoose.Schema({
  taskId: { type: mongoose.Schema.Types.ObjectId, ref: 'Task', required: true },
  senderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  message: { type: String, required: true, trim: true },
  fileUrl: String,
  createdAt: { type: Date, default: Date.now }
});

const User = mongoose.models.User || mongoose.model('User', userSchema);
const Task = mongoose.models.Task || mongoose.model('Task', taskSchema);
const Chat = mongoose.models.Chat || mongoose.model('Chat', chatSchema);

async function canAccessTask(taskId, userId) {
  return Task.findOne({
    _id: taskId,
    $or: [
      { requesterId: userId },
      { helperId: userId }
    ]
  }).select('_id requesterId helperId title');
}

async function reconcileTaskData() {
  await Task.collection.updateMany(
    { estimatedAmount: { $exists: false }, amount: { $exists: true } },
    { $rename: { amount: 'estimatedAmount' } }
  );
}

function createRateLimiter({ windowMs, maxAttempts, keyBuilder, message }) {
  const attempts = new Map();

  return (req, res, next) => {
    const key = keyBuilder(req);
    const now = Date.now();
    const current = attempts.get(key);

    if (!current || current.resetAt <= now) {
      attempts.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    current.count += 1;
    if (current.count > maxAttempts) {
      const retryAfterSeconds = Math.ceil((current.resetAt - now) / 1000);
      res.set('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({ error: message });
    }

    return next();
  };
}

function createAuthMiddleware(jwtSecret) {
  return async (req, res, next) => {
    try {
      const token = getTokenFromHeader(req.header('Authorization'));
      if (!token) {
        return res.status(401).json({ error: 'Please authenticate' });
      }

      const decoded = jwt.verify(token, jwtSecret);
      const user = await User.findById(decoded.userId);

      if (!user) {
        return res.status(401).json({ error: 'Please authenticate' });
      }

      req.user = user;
      req.userId = decoded.userId;
      return next();
    } catch (error) {
      return res.status(401).json({ error: 'Please authenticate' });
    }
  };
}

function configureSocket(io, jwtSecret) {
  io.use(async (socket, next) => {
    try {
      const handshakeToken = socket.handshake.auth && socket.handshake.auth.token;
      const headerToken = getTokenFromHeader(socket.handshake.headers.authorization);
      const token = handshakeToken || headerToken;

      if (!token) {
        return next(new Error('Unauthorized'));
      }

      const decoded = jwt.verify(token, jwtSecret);
      const user = await User.findById(decoded.userId);

      if (!user) {
        return next(new Error('Unauthorized'));
      }

      socket.user = user;
      return next();
    } catch (error) {
      return next(new Error('Unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    socket.messageWindow = {
      count: 0,
      resetAt: Date.now() + SOCKET_MESSAGE_WINDOW_MS
    };

    socket.on('join-task', async (taskId, callback) => {
      try {
        const task = await canAccessTask(taskId, socket.user._id);
        if (!task) {
          throw new Error('Not authorized for this chat');
        }

        socket.join(`task-${taskId}`);

        if (typeof callback === 'function') {
          callback({ ok: true });
        }
      } catch (error) {
        if (typeof callback === 'function') {
          callback({ ok: false, error: error.message });
        } else {
          socket.emit('chat-error', { error: error.message });
        }
      }
    });

    socket.on('send-message', async (payload, callback) => {
      try {
        const now = Date.now();
        if (socket.messageWindow.resetAt <= now) {
          socket.messageWindow = {
            count: 0,
            resetAt: now + SOCKET_MESSAGE_WINDOW_MS
          };
        }

        socket.messageWindow.count += 1;
        if (socket.messageWindow.count > SOCKET_MESSAGE_MAX_ATTEMPTS) {
          throw new Error('Too many messages sent too quickly');
        }

        const taskId = normalizeString(payload && payload.taskId, 'Task ID', 100);
        const message = normalizeString(payload && payload.message, 'Message', MAX_MESSAGE_LENGTH);
        const task = await canAccessTask(taskId, socket.user._id);

        if (!task) {
          throw new Error('Not authorized for this chat');
        }

        const chat = await Chat.create({
          taskId,
          senderId: socket.user._id,
          message
        });

        const emittedMessage = {
          _id: toObjectIdValue(chat._id),
          taskId: toObjectIdValue(chat.taskId),
          senderId: toObjectIdValue(chat.senderId),
          senderName: socket.user.name,
          message: chat.message,
          createdAt: chat.createdAt
        };

        io.to(`task-${taskId}`).emit('new-message', emittedMessage);

        if (typeof callback === 'function') {
          callback({ ok: true, message: emittedMessage });
        }
      } catch (error) {
        if (typeof callback === 'function') {
          callback({ ok: false, error: error.message });
        } else {
          socket.emit('chat-error', { error: error.message });
        }
      }
    });
  });
}

function createServer(options = {}) {
  const config = buildConfig(options);
  const app = express();
  const server = http.createServer(app);
  const io = new Server(server);
  const authMiddleware = createAuthMiddleware(config.jwtSecret);
  const authRateLimiter = createRateLimiter({
    windowMs: AUTH_WINDOW_MS,
    maxAttempts: AUTH_MAX_ATTEMPTS,
    keyBuilder: (req) => `auth:${req.ip}:${req.path}`,
    message: 'Too many authentication attempts. Please wait and try again.'
  });
  const mutationRateLimiter = createRateLimiter({
    windowMs: MUTATION_WINDOW_MS,
    maxAttempts: MUTATION_MAX_ATTEMPTS,
    keyBuilder: (req) => `mut:${req.ip}:${req.user ? req.user._id : 'guest'}:${req.path}`,
    message: 'Too many requests. Please slow down and try again.'
  });

  app.disable('x-powered-by');
  app.use(express.json({ limit: '25kb' }));
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' https://cdn.jsdelivr.net https://cdn.socket.io https://accounts.google.com; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; img-src 'self' data: https://*.gstatic.com; font-src 'self' https://cdn.jsdelivr.net; connect-src 'self' ws: wss: https://accounts.google.com; frame-src 'self' https://accounts.google.com;"
    );
    next();
  });
  app.use(express.static('public'));
  configureSocket(io, config.jwtSecret);

  app.get('/api/test', (req, res) => {
    res.json({ message: 'API is working' });
  });

  app.get('/api/config', (req, res) => {
    res.json({
      googleAuthEnabled: Boolean(config.googleClientId),
      googleClientId: config.googleClientId || ''
    });
  });

  app.post('/api/auth/register', authRateLimiter, async (req, res) => {
    try {
      const name = normalizeString(req.body.name, 'Name', 100);
      const email = normalizeString(req.body.email, 'Email', 120).toLowerCase();
      const password = validatePassword(req.body.password);
      const regNumber = validateRegistrationNumber(req.body.regNumber);
      const phone = validatePhone(req.body.phone);
      const gender = normalizeString(req.body.gender, 'Gender', 20);
      const building = normalizeString(req.body.building, 'Building', 120);

      if (!email.endsWith('@vitstudent.ac.in')) {
        return res.status(400).json({
          error: 'Only VIT student emails (@vitstudent.ac.in) are allowed'
        });
      }

      if (!BUILDING_OPTIONS.includes(building)) {
        return res.status(400).json({ error: 'Please select a valid building' });
      }

      const existingUser = await User.findOne({ $or: [{ email }, { regNumber }] });
      if (existingUser) {
        return res.status(400).json({ error: 'User already exists' });
      }

      const hashedPassword = await bcrypt.hash(password, 10);
      const user = await User.create({
        name,
        email,
        password: hashedPassword,
        regNumber,
        phone,
        gender,
        building,
        helperWorkSpot: building,
        authProvider: 'local',
        isVerified: true
      });

      const token = signAuthToken(user._id, config);
      return res.status(201).json(authPayload(user, config, token));
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
  });

  app.post('/api/auth/login', authRateLimiter, async (req, res) => {
    try {
      const email = normalizeString(req.body.email, 'Email', 120).toLowerCase();
      const password = validatePassword(req.body.password);
      const user = await User.findOne({ email });

      if (!user) {
        return res.status(401).json({ error: 'Invalid credentials' });
      }

      if (!user.password) {
        return res.status(400).json({ error: 'This account uses Google sign-in. Please continue with Google.' });
      }

      const isMatch = await bcrypt.compare(password, user.password);
      if (!isMatch) {
        return res.status(401).json({ error: 'Invalid credentials' });
      }

      if (!user.isVerified) {
        return res.status(401).json({ error: 'Account not verified' });
      }

      const token = signAuthToken(user._id, config);
      return res.json(authPayload(user, config, token));
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
  });

  app.post('/api/auth/forgot-password', authRateLimiter, async (req, res) => {
    try {
      const email = normalizeString(req.body.email, 'Email', 120).toLowerCase();
      const regNumber = validateRegistrationNumber(req.body.regNumber);
      const phone = validatePhone(req.body.phone);
      const newPassword = validatePassword(req.body.newPassword);

      const user = await User.findOne({ email, regNumber, phone });
      if (!user) {
        return res.status(404).json({ error: 'No account matched the recovery details provided' });
      }

      if (user.authProvider === 'google' && !user.password) {
        return res.status(400).json({ error: 'This account is secured with Google sign-in. Please continue with Google.' });
      }

      const resetToken = crypto.randomBytes(24).toString('hex');
      const passwordResetTokenHash = crypto.createHash('sha256').update(resetToken).digest('hex');
      const passwordResetExpiresAt = new Date(Date.now() + PASSWORD_RESET_WINDOW_MS);
      const hashedPassword = await bcrypt.hash(newPassword, 10);

      user.password = hashedPassword;
      user.passwordResetTokenHash = passwordResetTokenHash;
      user.passwordResetExpiresAt = passwordResetExpiresAt;
      await user.save();

      return res.json({
        message: 'Password reset successful. You can now log in with your new password.',
        resetMethod: 'verified-identity'
      });
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
  });

  app.post('/api/auth/google', authRateLimiter, async (req, res) => {
    try {
      const credential = normalizeString(req.body.credential, 'Google credential', 4096);
      const googleProfile = await verifyGoogleCredential(credential, config);
      const email = normalizeString(googleProfile.email, 'Google email', 120).toLowerCase();

      if (!googleProfile.email_verified) {
        return res.status(400).json({ error: 'Google account email must be verified' });
      }

      if (!email.endsWith('@vitstudent.ac.in')) {
        return res.status(400).json({ error: 'Only VIT student Google accounts are allowed' });
      }

      let user = await User.findOne({
        $or: [
          { email },
          { googleId: googleProfile.sub }
        ]
      });

      if (user) {
        user.googleId = googleProfile.sub;
        user.authProvider = 'google';
        user.isVerified = true;
        await user.save();

        const token = signAuthToken(user._id, config);
        return res.json(authPayload(user, config, token));
      }

      const profile = req.body.profile || {};
      const regNumber = profile.regNumber ? validateRegistrationNumber(profile.regNumber) : null;
      const phone = profile.phone ? validatePhone(profile.phone) : null;
      const gender = profile.gender ? normalizeString(profile.gender, 'Gender', 20) : null;
      const building = profile.building ? normalizeString(profile.building, 'Building', 120) : null;

      if (!regNumber || !phone || !gender || !building) {
        return res.status(200).json({
          requiresProfile: true,
          profileSeed: {
            name: normalizeString(googleProfile.name || email.split('@')[0], 'Name', 100),
            email
          }
        });
      }

      if (!BUILDING_OPTIONS.includes(building)) {
        return res.status(400).json({ error: 'Please select a valid building' });
      }

      const existingUser = await User.findOne({ $or: [{ email }, { regNumber }] });
      if (existingUser) {
        return res.status(400).json({ error: 'A user with this email or registration number already exists' });
      }

      user = await User.create({
        name: normalizeString(profile.name || googleProfile.name || email.split('@')[0], 'Name', 100),
        email,
        regNumber,
        phone,
        gender,
        building,
        helperWorkSpot: building,
        authProvider: 'google',
        googleId: googleProfile.sub,
        isVerified: true
      });

      const token = signAuthToken(user._id, config);
      return res.status(201).json(authPayload(user, config, token));
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
  });

  app.get('/api/auth/verify', authMiddleware, (req, res) => {
    res.json(authPayload(req.user, config));
  });

  app.patch('/api/profile/helper-work-spot', authMiddleware, mutationRateLimiter, async (req, res) => {
    try {
      const helperWorkSpot = normalizeString(req.body.helperWorkSpot, 'Helper work spot', 120);

      if (!BUILDING_OPTIONS.includes(helperWorkSpot)) {
        return res.status(400).json({ error: 'Please select a valid helper work spot' });
      }

      const updatedUser = await User.findByIdAndUpdate(
        req.user._id,
        { $set: { helperWorkSpot } },
        { new: true }
      );

      return res.json({
        user: serializeUser(updatedUser),
        config: {
          googleAuthEnabled: Boolean(config.googleClientId),
          googleClientId: config.googleClientId || ''
        }
      });
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
  });

  app.post('/api/tasks', authMiddleware, mutationRateLimiter, async (req, res) => {
    try {
      const title = normalizeString(req.body.title, 'Title', 120);
      const description = normalizeString(req.body.description, 'Description', 1000);
      const category = normalizeString(req.body.category, 'Category', 50);
      const location = normalizeString(req.body.location, 'Pickup location', 120);
      const destination = normalizeString(req.body.destination, 'Delivery location', 120);
      const estimatedAmount = normalizeAmount(req.body.estimatedAmount, 'Estimated amount', MAX_TASK_AMOUNT);
      const timeDeadline = parseOptionalDate(req.body.timeDeadline);

      if (!TASK_CATEGORIES.includes(category)) {
        return res.status(400).json({ error: 'Invalid task category' });
      }

      if (!BUILDING_OPTIONS.includes(destination)) {
        return res.status(400).json({ error: 'Invalid delivery location' });
      }

      const task = await Task.create({
        title,
        description,
        category,
        requesterId: req.user._id,
        location,
        destination,
        estimatedAmount,
        timeDeadline
      });

      return res.status(201).json(task);
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
  });

  app.get('/api/tasks/open', authMiddleware, async (req, res) => {
    try {
      const tasks = await Task.find({
        status: 'open',
        requesterId: { $ne: req.user._id }
      })
        .populate('requesterId', 'name rating building')
        .sort('-createdAt');

      const tasksWithHelperCount = await Promise.all(tasks.map(async (task) => {
        const helperCount = await User.countDocuments({
          isVerified: true,
          _id: { $ne: task.requesterId }
        });

        return {
          ...task.toObject(),
          availableHelpers: helperCount
        };
      }));

      res.json(tasksWithHelperCount);
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });

  app.get('/api/helpers/count', authMiddleware, async (req, res) => {
    try {
      const count = await User.countDocuments({
        isVerified: true,
        _id: { $ne: req.user._id }
      });
      res.json({ count });
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });

  app.get('/api/tasks/my-helping', authMiddleware, async (req, res) => {
    try {
      const tasks = await Task.find({
        helperId: req.user._id,
        status: { $in: ['assigned', 'in-progress', 'awaiting-confirmation'] }
      })
        .populate('requesterId', 'name rating building')
        .sort('-createdAt');

      res.json(tasks);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/tasks/my-requested', authMiddleware, async (req, res) => {
    try {
      const tasks = await Task.find({
        requesterId: req.user._id,
        status: { $in: ['open', 'assigned', 'in-progress', 'awaiting-confirmation'] }
      })
        .populate('helperId', 'name rating building')
        .sort('-createdAt');

      res.json(tasks);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/tasks/:taskId/accept', authMiddleware, mutationRateLimiter, async (req, res) => {
    try {
      const task = await Task.findOneAndUpdate(
        {
          _id: req.params.taskId,
          status: 'open',
          requesterId: { $ne: req.user._id }
        },
        {
          $set: {
            helperId: req.user._id,
            status: 'assigned'
          }
        },
        { new: true }
      );

      if (!task) {
        return res.status(400).json({ error: 'Task not available' });
      }

      return res.json(task);
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
  });

  app.post('/api/tasks/:taskId/in-progress', authMiddleware, mutationRateLimiter, async (req, res) => {
    try {
      const task = await Task.findById(req.params.taskId);

      if (!task) {
        return res.status(404).json({ error: 'Task not found' });
      }

      if (!task.helperId || toObjectIdValue(task.helperId) !== toObjectIdValue(req.user._id)) {
        return res.status(403).json({ error: 'Not authorized' });
      }

      if (task.status !== 'assigned') {
        return res.status(400).json({ error: 'Task must be assigned before it can start' });
      }

      task.status = 'in-progress';
      await task.save();

      return res.json(task);
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
  });

  app.post('/api/tasks/:taskId/complete', authMiddleware, mutationRateLimiter, async (req, res) => {
    try {
      const task = await Task.findById(req.params.taskId);

      if (!task) {
        return res.status(404).json({ error: 'Task not found' });
      }

      if (!task.helperId || toObjectIdValue(task.helperId) !== toObjectIdValue(req.user._id)) {
        return res.status(403).json({ error: 'Not authorized' });
      }

      if (task.status !== 'in-progress') {
        return res.status(400).json({ error: 'Task must be in progress before completion' });
      }

      task.status = 'awaiting-confirmation';
      await task.save();

      return res.json({
        message: 'Task marked as delivered and is awaiting requester confirmation',
        task
      });
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
  });

  app.post('/api/tasks/:taskId/confirm', authMiddleware, mutationRateLimiter, async (req, res) => {
    try {
      const task = await Task.findById(req.params.taskId);

      if (!task) {
        return res.status(404).json({ error: 'Task not found' });
      }

      if (toObjectIdValue(task.requesterId) !== toObjectIdValue(req.user._id)) {
        return res.status(403).json({ error: 'Not authorized' });
      }

      if (task.status !== 'awaiting-confirmation') {
        return res.status(400).json({ error: 'Task must be awaiting confirmation' });
      }

      const completedAt = new Date();
      const finalizedTask = await Task.findOneAndUpdate(
        {
          _id: task._id,
          status: 'awaiting-confirmation'
        },
        {
          $set: {
            status: 'completed',
            completedAt
          }
        },
        { new: true }
      );

      if (!finalizedTask) {
        return res.status(409).json({ error: 'Task was already confirmed' });
      }

      const updatedHelper = await User.findByIdAndUpdate(
        task.helperId,
        {
          $inc: {
            points: 10,
            tasksHelped: 1
          }
        },
        { new: true }
      );

      if (!updatedHelper) {
        await Task.findByIdAndUpdate(task._id, {
          $set: {
            status: 'awaiting-confirmation'
          },
          $unset: {
            completedAt: 1
          }
        });
        return res.status(500).json({ error: 'Helper not found while finalizing task' });
      }

      await User.findByIdAndUpdate(task.requesterId, {
        $inc: {
          tasksCompleted: 1
        }
      });

      return res.json({
        message: 'Delivery confirmed successfully',
        task: {
          ...finalizedTask.toObject(),
          status: 'completed',
          completedAt
        }
      });
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
  });

  app.get('/api/tasks/my-tasks', authMiddleware, async (req, res) => {
    try {
      const requested = await Task.find({
        requesterId: req.user._id,
        status: { $in: ['open', 'assigned', 'in-progress', 'awaiting-confirmation'] }
      }).populate('helperId', 'name rating');

      const helping = await Task.find({
        helperId: req.user._id,
        status: { $in: ['assigned', 'in-progress', 'awaiting-confirmation'] }
      }).populate('requesterId', 'name rating');

      const completed = await Task.find({
        $or: [
          { requesterId: req.user._id, status: 'completed' },
          { helperId: req.user._id, status: 'completed' }
        ]
      }).populate('requesterId helperId', 'name rating');

      res.json({
        requested,
        helping,
        completed
      });
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });

  app.post('/api/tasks/:taskId/rate', authMiddleware, mutationRateLimiter, async (req, res) => {
    try {
      const ratingValue = parseInt(req.body.rating, 10);
      const feedback = typeof req.body.feedback === 'string' ? req.body.feedback.trim() : '';
      const forUser = req.body.forUser;

      if (!Number.isInteger(ratingValue) || ratingValue < 1 || ratingValue > 5) {
        return res.status(400).json({ error: 'Rating must be between 1 and 5' });
      }

      const task = await Task.findById(req.params.taskId);
      if (!task) {
        return res.status(404).json({ error: 'Task not found' });
      }

      if (task.status !== 'completed') {
        return res.status(400).json({ error: 'Can only rate completed tasks' });
      }

      if (forUser === 'helper') {
        if (toObjectIdValue(task.requesterId) !== toObjectIdValue(req.user._id)) {
          return res.status(403).json({ error: 'Not authorized to rate this helper' });
        }

        if (task.helperRating) {
          return res.status(400).json({ error: 'You have already rated this helper' });
        }

        const helper = await User.findById(task.helperId);
        if (!helper) {
          return res.status(404).json({ error: 'Helper not found' });
        }

        task.helperRating = ratingValue;
        task.helperFeedback = feedback;

        const currentTotal = helper.rating * helper.totalRatings;
        helper.totalRatings += 1;
        helper.rating = Math.min((currentTotal + ratingValue) / helper.totalRatings, 5);
        helper.points += ratingValue >= 4 ? 5 : 0;
        await helper.save();
      } else if (forUser === 'requester') {
        if (!task.helperId || toObjectIdValue(task.helperId) !== toObjectIdValue(req.user._id)) {
          return res.status(403).json({ error: 'Not authorized to rate this requester' });
        }

        if (task.requesterRating) {
          return res.status(400).json({ error: 'You have already rated this requester' });
        }

        const requester = await User.findById(task.requesterId);
        if (!requester) {
          return res.status(404).json({ error: 'Requester not found' });
        }

        task.requesterRating = ratingValue;
        task.requesterFeedback = feedback;

        const currentTotal = requester.rating * requester.totalRatings;
        requester.totalRatings += 1;
        requester.rating = Math.min((currentTotal + ratingValue) / requester.totalRatings, 5);
        requester.points += ratingValue >= 4 ? 5 : 0;
        await requester.save();
      } else {
        return res.status(400).json({ error: 'Invalid rating target' });
      }

      await task.save();

      return res.json({
        message: 'Rating submitted successfully',
        taskId: task._id,
        rating: ratingValue
      });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/chat/:taskId', authMiddleware, async (req, res) => {
    try {
      const task = await canAccessTask(req.params.taskId, req.user._id);
      if (!task) {
        return res.status(403).json({ error: 'Not authorized for this chat' });
      }

      const messages = await Chat.find({ taskId: req.params.taskId })
        .populate('senderId', 'name')
        .sort('createdAt');

      return res.json(messages);
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
  });

  app.get('/api/leaderboard', authMiddleware, async (req, res) => {
    try {
      const topHelpers = await User.find({ tasksHelped: { $gt: 0 } })
        .sort('-points')
        .limit(10)
        .select('name points tasksHelped rating');

      res.json(topHelpers);
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });

  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
  });

  return { app, server, io, config };
}

async function startServer(options = {}) {
  const instance = createServer(options);

  if (!options.skipDatabase) {
    await connectDatabase(instance.config.mongoUri);
  }

  if (!options.skipReconcile) {
    await reconcileTaskData();
  }

  await new Promise((resolve) => {
    instance.server.listen(instance.config.port, resolve);
  });

  instance.port = instance.server.address().port;

  return instance;
}

async function stopServer(instance, { disconnect = false } = {}) {
  if (!instance) {
    return;
  }

  await new Promise((resolve, reject) => {
    instance.io.close();
    instance.server.close((error) => {
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    });
  });

  if (disconnect) {
    await disconnectDatabase();
  }
}

if (require.main === module) {
  startServer()
    .then((instance) => {
      console.log('MongoDB connected successfully');
      console.log(`Server running on port ${instance.config.port}`);
      console.log(`Visit http://localhost:${instance.config.port} to access the application`);
    })
    .catch((error) => {
      console.error('Failed to start server:', error.message);
      process.exit(1);
    });
}

module.exports = {
  BUILDING_OPTIONS,
  Chat,
  Task,
  TASK_STATUSES,
  User,
  authPayload,
  buildConfig,
  connectDatabase,
  createServer,
  disconnectDatabase,
  normalizeAmount,
  normalizeString,
  reconcileTaskData,
  serializeUser,
  startServer,
  stopServer
};
