const assert = require('node:assert/strict');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { io: createSocketClient } = require('socket.io-client');

const {
  Chat,
  Task,
  User,
  connectDatabase,
  disconnectDatabase,
  startServer,
  stopServer
} = require('../server');
const { escapeAttribute, escapeHtml } = require('../public/render-utils');

async function jsonRequest(baseUrl, pathname, options = {}) {
  const response = await fetch(`${baseUrl}${pathname}`, options);
  let body = null;

  try {
    body = await response.json();
  } catch (error) {
    body = null;
  }

  return { response, body };
}

function authHeader(token) {
  return {
    Authorization: `Bearer ${token}`
  };
}

async function registerUser(baseUrl, overrides = {}) {
  const suffix = Math.random().toString(36).slice(2, 8);
  const payload = Object.assign({
    name: `User ${suffix}`,
    email: `${suffix}@vitstudent.ac.in`,
    password: 'Password123!',
    regNumber: `22BCE${suffix.toUpperCase()}`,
    phone: '9876543210',
    gender: 'male',
    building: 'MB'
  }, overrides);

  const { response, body } = await jsonRequest(baseUrl, '/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  assert.equal(response.status, 201, JSON.stringify(body));
  return body;
}

async function createTask(baseUrl, token, overrides = {}) {
  const payload = Object.assign({
    title: 'Pickup snacks',
    category: 'food',
    description: 'Grab a snack order from the cafe',
    location: 'Main Gate',
    destination: 'MB',
    estimatedAmount: 50,
    timeDeadline: new Date(Date.now() + 60 * 60 * 1000).toISOString()
  }, overrides);

  return jsonRequest(baseUrl, '/api/tasks', {
    method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/json' }, authHeader(token)),
    body: JSON.stringify(payload)
  });
}

async function withServer(config, fn) {
  const mongoServer = await MongoMemoryServer.create();
  const instance = await startServer({
    mongoUri: mongoServer.getUri(),
    jwtSecret: config.jwtSecret || 'test-secret',
    googleClientId: config.googleClientId || '',
    googleVerifier: config.googleVerifier,
    port: 0
  });
  const baseUrl = `http://127.0.0.1:${instance.port}`;

  try {
    await fn({ baseUrl, mongoServer, instance });
  } finally {
    await stopServer(instance, { disconnect: true });
    await mongoServer.stop();
  }
}

async function connectSocket(baseUrl, token) {
  const socket = createSocketClient(baseUrl, {
    auth: { token },
    transports: ['websocket']
  });

  await new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });

  return socket;
}

const tests = [
  {
    name: 'register, login, and verify expose current auth config',
    run: async () => withServer({ googleClientId: 'google-client-id' }, async ({ baseUrl }) => {
      const registered = await registerUser(baseUrl, { gender: 'female' });
      assert.equal(registered.config.googleAuthEnabled, true);

      const login = await jsonRequest(baseUrl, '/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: registered.user.email,
          password: 'Password123!'
        })
      });

      assert.equal(login.response.status, 200, JSON.stringify(login.body));

      const verify = await jsonRequest(baseUrl, '/api/auth/verify', {
        headers: authHeader(login.body.token)
      });

      assert.equal(verify.response.status, 200, JSON.stringify(verify.body));
      assert.equal(verify.body.user.email, registered.user.email);
      assert.equal(verify.body.config.googleAuthEnabled, true);
    })
  },
  {
    name: 'forgot password resets credentials after identity verification',
    run: async () => withServer({}, async ({ baseUrl }) => {
      const registered = await registerUser(baseUrl, {
        email: 'recover@vitstudent.ac.in',
        regNumber: '22BCERECV1',
        phone: '9998887776'
      });

      const reset = await jsonRequest(baseUrl, '/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: registered.user.email,
          regNumber: '22BCERECV1',
          phone: '9998887776',
          newPassword: 'NewPassword123!'
        })
      });

      assert.equal(reset.response.status, 200, JSON.stringify(reset.body));

      const newLogin = await jsonRequest(baseUrl, '/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: registered.user.email,
          password: 'NewPassword123!'
        })
      });

      assert.equal(newLogin.response.status, 200, JSON.stringify(newLogin.body));
    })
  },
  {
    name: 'google auth creates a new student account and logs in later',
    run: async () => withServer({
      googleClientId: 'google-client-id',
      googleVerifier: async (credential) => {
        assert.equal(credential, 'google-token');
        return {
          sub: 'google-user-1',
          email: 'googlefresh@vitstudent.ac.in',
          email_verified: true,
          name: 'Google Fresh'
        };
      }
    }, async ({ baseUrl }) => {
      const firstStep = await jsonRequest(baseUrl, '/api/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential: 'google-token' })
      });

      assert.equal(firstStep.response.status, 200, JSON.stringify(firstStep.body));
      assert.equal(firstStep.body.requiresProfile, true);

      const completed = await jsonRequest(baseUrl, '/api/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          credential: 'google-token',
          profile: {
            regNumber: '22BCEGOOG1',
            phone: '9876543211',
            gender: 'female',
            building: 'MB'
          }
        })
      });

      assert.equal(completed.response.status, 201, JSON.stringify(completed.body));
      assert.equal(completed.body.user.authProvider, 'google');

      const repeatLogin = await jsonRequest(baseUrl, '/api/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential: 'google-token' })
      });

      assert.equal(repeatLogin.response.status, 200, JSON.stringify(repeatLogin.body));
      assert.equal(repeatLogin.body.user.email, 'googlefresh@vitstudent.ac.in');
    })
  },
  {
    name: 'tasks store only an estimated amount for cash on delivery',
    run: async () => withServer({}, async ({ baseUrl }) => {
      const requester = await registerUser(baseUrl, { building: 'Main Gate' });

      const created = await createTask(baseUrl, requester.token, {
        title: 'Hostel block route',
        location: 'Mens Hostel J',
        destination: 'Ladies Hostel K',
        estimatedAmount: 40
      });

      assert.equal(created.response.status, 201, JSON.stringify(created.body));
      assert.equal(created.body.estimatedAmount, 40);
      assert.equal(Object.hasOwn(created.body, 'amount'), false);
    })
  },
  {
    name: 'open tasks expose campus-wide work and hide completed tasks',
    run: async () => withServer({}, async ({ baseUrl }) => {
      const requester = await registerUser(baseUrl, {
        email: 'samebuilding@vitstudent.ac.in',
        regNumber: '22BCESAME1',
        building: 'Main Gate'
      });
      const helper = await registerUser(baseUrl, {
        email: 'viewer@vitstudent.ac.in',
        regNumber: '22BCEVIEW1',
        building: 'MB'
      });

      const openTask = await createTask(baseUrl, requester.token, {
        title: 'Visible task',
        destination: 'MB'
      });
      const doneTask = await createTask(baseUrl, requester.token, {
        title: 'Completed task',
        destination: 'TT'
      });

      await jsonRequest(baseUrl, `/api/tasks/${doneTask.body._id}/accept`, {
        method: 'POST',
        headers: authHeader(helper.token)
      });
      await jsonRequest(baseUrl, `/api/tasks/${doneTask.body._id}/in-progress`, {
        method: 'POST',
        headers: authHeader(helper.token)
      });
      await jsonRequest(baseUrl, `/api/tasks/${doneTask.body._id}/complete`, {
        method: 'POST',
        headers: authHeader(helper.token)
      });
      await jsonRequest(baseUrl, `/api/tasks/${doneTask.body._id}/confirm`, {
        method: 'POST',
        headers: authHeader(requester.token)
      });

      const openTasks = await jsonRequest(baseUrl, '/api/tasks/open', {
        headers: authHeader(helper.token)
      });

      assert.equal(openTasks.response.status, 200, JSON.stringify(openTasks.body));
      assert.deepEqual(openTasks.body.map((task) => task.title), [openTask.body.title]);
    })
  },
  {
    name: 'dashboards exclude completed tasks but history keeps them',
    run: async () => withServer({}, async ({ baseUrl }) => {
      const requester = await registerUser(baseUrl, {
        email: 'historyrequester@vitstudent.ac.in',
        regNumber: '22BCEHIST1',
        building: 'Main Gate'
      });
      const helper = await registerUser(baseUrl, {
        email: 'historyhelper@vitstudent.ac.in',
        regNumber: '22BCEHIST2',
        building: 'MB'
      });

      const created = await createTask(baseUrl, requester.token, {
        title: 'History task',
        estimatedAmount: 75
      });
      const taskId = created.body._id;

      await jsonRequest(baseUrl, `/api/tasks/${taskId}/accept`, {
        method: 'POST',
        headers: authHeader(helper.token)
      });
      await jsonRequest(baseUrl, `/api/tasks/${taskId}/in-progress`, {
        method: 'POST',
        headers: authHeader(helper.token)
      });
      await jsonRequest(baseUrl, `/api/tasks/${taskId}/complete`, {
        method: 'POST',
        headers: authHeader(helper.token)
      });
      await jsonRequest(baseUrl, `/api/tasks/${taskId}/confirm`, {
        method: 'POST',
        headers: authHeader(requester.token)
      });

      const requesterDashboard = await jsonRequest(baseUrl, '/api/tasks/my-requested', {
        headers: authHeader(requester.token)
      });
      const helperDashboard = await jsonRequest(baseUrl, '/api/tasks/my-helping', {
        headers: authHeader(helper.token)
      });
      const requesterHistory = await jsonRequest(baseUrl, '/api/tasks/my-tasks', {
        headers: authHeader(requester.token)
      });

      assert.equal(requesterDashboard.response.status, 200, JSON.stringify(requesterDashboard.body));
      assert.equal(helperDashboard.response.status, 200, JSON.stringify(helperDashboard.body));
      assert.equal(requesterDashboard.body.length, 0);
      assert.equal(helperDashboard.body.length, 0);
      assert.equal(requesterHistory.body.completed.length, 1);
      assert.equal(requesterHistory.body.completed[0].title, 'History task');
    })
  },
  {
    name: 'task confirmation updates helper and requester stats without wallet state',
    run: async () => withServer({}, async ({ baseUrl }) => {
      const requester = await registerUser(baseUrl, { building: 'Main Gate' });
      const helper = await registerUser(baseUrl, {
        email: 'confirmhelper@vitstudent.ac.in',
        regNumber: '22BCEHELP1',
        building: 'MB'
      });

      const created = await createTask(baseUrl, requester.token, { estimatedAmount: 40 });
      const taskId = created.body._id;

      await jsonRequest(baseUrl, `/api/tasks/${taskId}/accept`, {
        method: 'POST',
        headers: authHeader(helper.token)
      });
      await jsonRequest(baseUrl, `/api/tasks/${taskId}/in-progress`, {
        method: 'POST',
        headers: authHeader(helper.token)
      });
      await jsonRequest(baseUrl, `/api/tasks/${taskId}/complete`, {
        method: 'POST',
        headers: authHeader(helper.token)
      });

      const confirm = await jsonRequest(baseUrl, `/api/tasks/${taskId}/confirm`, {
        method: 'POST',
        headers: authHeader(requester.token)
      });

      assert.equal(confirm.response.status, 200, JSON.stringify(confirm.body));

      const requesterAfterConfirm = await User.findById(requester.user.id);
      const helperAfterConfirm = await User.findById(helper.user.id);
      assert.equal(requesterAfterConfirm.tasksCompleted, 1);
      assert.equal(helperAfterConfirm.points, 10);
      assert.equal(helperAfterConfirm.tasksHelped, 1);
      assert.equal(Object.hasOwn(requesterAfterConfirm.toObject(), 'walletBalance'), false);
    })
  },
  {
    name: 'chat access is limited and socket sender identity comes from the server',
    run: async () => withServer({}, async ({ baseUrl }) => {
      const requester = await registerUser(baseUrl, {
        email: 'chatrequester@vitstudent.ac.in',
        regNumber: '22BCECHAT1',
        building: 'Main Gate'
      });
      const helper = await registerUser(baseUrl, {
        email: 'chathelper@vitstudent.ac.in',
        regNumber: '22BCECHAT2',
        building: 'MB'
      });
      const outsider = await registerUser(baseUrl, {
        email: 'outsider@vitstudent.ac.in',
        regNumber: '22BCECHAT3',
        building: 'TT'
      });

      const created = await createTask(baseUrl, requester.token, { title: '<b>Unsafe</b>' });
      const taskId = created.body._id;

      await jsonRequest(baseUrl, `/api/tasks/${taskId}/accept`, {
        method: 'POST',
        headers: authHeader(helper.token)
      });

      const outsiderHistory = await jsonRequest(baseUrl, `/api/chat/${taskId}`, {
        headers: authHeader(outsider.token)
      });
      assert.equal(outsiderHistory.response.status, 403, JSON.stringify(outsiderHistory.body));

      const outsiderSocket = await connectSocket(baseUrl, outsider.token);
      const helperSocket = await connectSocket(baseUrl, helper.token);

      try {
        const outsiderJoin = await new Promise((resolve) => {
          outsiderSocket.emit('join-task', taskId, resolve);
        });
        assert.equal(outsiderJoin.ok, false);

        const helperJoin = await new Promise((resolve) => {
          helperSocket.emit('join-task', taskId, resolve);
        });
        assert.equal(helperJoin.ok, true);

        const helperSend = await new Promise((resolve) => {
          helperSocket.emit('send-message', {
            taskId,
            senderId: outsider.user.id,
            senderName: 'Mallory',
            message: 'hello from helper'
          }, resolve);
        });
        assert.equal(helperSend.ok, true);

        const storedMessages = await jsonRequest(baseUrl, `/api/chat/${taskId}`, {
          headers: authHeader(requester.token)
        });
        assert.equal(storedMessages.response.status, 200, JSON.stringify(storedMessages.body));
        assert.equal(storedMessages.body.length, 1);
        assert.equal(storedMessages.body[0].senderId.name, helper.user.name);
        assert.equal(storedMessages.body[0].message, 'hello from helper');
      } finally {
        outsiderSocket.close();
        helperSocket.close();
      }
    })
  },
  {
    name: 'task data reconciliation renames legacy amount fields',
    run: async () => {
      const mongoServer = await MongoMemoryServer.create();
      const mongoUri = mongoServer.getUri();

      try {
        await connectDatabase(mongoUri);

        const requester = await User.create({
          name: 'Legacy Requester',
          email: 'legacy@vitstudent.ac.in',
          password: 'hashed',
          regNumber: '22BCELEG1',
          phone: '9999999999',
          gender: 'male',
          building: 'Main Gate'
        });

        await Task.collection.insertOne({
          title: 'Legacy Task',
          description: 'Old estimate field',
          category: 'food',
          requesterId: requester._id,
          location: 'Main Gate',
          destination: 'MB',
          amount: 40,
          status: 'open',
          createdAt: new Date()
        });

        await disconnectDatabase();

        const instance = await startServer({
          mongoUri,
          jwtSecret: 'reconcile-secret',
          port: 0
        });

        try {
          const refreshedTask = await Task.findOne({ title: 'Legacy Task' }).lean();
          assert.equal(refreshedTask.estimatedAmount, 40);
          assert.equal(Object.hasOwn(refreshedTask, 'amount'), false);
        } finally {
          await stopServer(instance, { disconnect: true });
        }
      } finally {
        await disconnectDatabase();
        await mongoServer.stop();
      }
    }
  },
  {
    name: 'client sanitizers neutralize markup and attribute breakers',
    run: async () => {
      const raw = `<script>alert("x")</script>'"\``;
      assert.equal(
        escapeHtml(raw),
        '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&#39;&quot;`'
      );
      assert.equal(
        escapeAttribute(raw),
        '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&#39;&quot;&#96;'
      );
    }
  }
];

async function run() {
  let failures = 0;

  for (const testCase of tests) {
    try {
      await testCase.run();
      console.log(`PASS ${testCase.name}`);
    } catch (error) {
      failures += 1;
      console.error(`FAIL ${testCase.name}`);
      console.error(error.stack || error);
    }
  }

  if (failures > 0) {
    process.exitCode = 1;
    throw new Error(`${failures} test(s) failed`);
  }
}

run().catch((error) => {
  console.error(error.stack || error);
  process.exitCode = 1;
});
