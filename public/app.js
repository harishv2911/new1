(function () {
  const mainContent = document.getElementById('main-content');
  const loginModal = new bootstrap.Modal(document.getElementById('loginModal'));
  const registerModal = new bootstrap.Modal(document.getElementById('registerModal'));
  const forgotPasswordModal = new bootstrap.Modal(document.getElementById('forgotPasswordModal'));
  const googleProfileModal = new bootstrap.Modal(document.getElementById('googleProfileModal'));
  const createTaskModal = new bootstrap.Modal(document.getElementById('createTaskModal'));
  const chatModal = new bootstrap.Modal(document.getElementById('chatModal'));
  const ratingModal = new bootstrap.Modal(document.getElementById('ratingModal'));
  const currencyFormatter = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2
  });

  const { escapeHtml, escapeAttribute } = window.RenderUtils;
  const taskCache = new Map();
  let currentUser = null;
  let appConfig = { googleAuthEnabled: false, googleClientId: '' };
  let socket = null;
  let currentTaskId = null;
  let pendingGoogleCredential = null;
  let googleInitialized = false;
  let googleInitAttempts = 0;

  function authHeaders() {
    return {
      Authorization: `Bearer ${localStorage.getItem('token')}`
    };
  }

  function formatMoney(value) {
    return currencyFormatter.format(Number(value || 0));
  }

  function setSession(payload) {
    currentUser = payload.user;
    currentUser.helperWorkSpot = currentUser.helperWorkSpot || currentUser.building;
    appConfig = Object.assign({}, appConfig, payload.config || {});
  }

  async function loadPublicConfig() {
    try {
      const response = await fetch('/api/config');
      if (!response.ok) {
        return;
      }

      const payload = await response.json();
      appConfig = Object.assign({}, appConfig, payload);
    } catch (error) {
      console.error('Unable to load public config:', error);
    }
  }

  function resetGoogleHints(message) {
    ['googleHeroHint', 'googleLoginHint', 'googleRegisterHint'].forEach((id) => {
      const element = document.getElementById(id);
      if (element) {
        element.textContent = message;
      }
    });
  }

  async function finalizeGoogleAuthRequest(payload) {
    const response = await fetch('/api/auth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || 'Google sign-in failed');
    }

    if (data.requiresProfile) {
      pendingGoogleCredential = payload.credential;
      document.getElementById('googleProfileName').value = data.profileSeed.name || '';
      document.getElementById('googleProfileEmail').value = data.profileSeed.email || '';
      googleProfileModal.show();
      return;
    }

    localStorage.setItem('token', data.token);
    setSession(data);
    pendingGoogleCredential = null;
    loginModal.hide();
    registerModal.hide();
    googleProfileModal.hide();
    showDashboard();
  }

  function renderGoogleButtons() {
    const slots = ['googleHeroButton', 'googleLoginButton', 'googleRegisterButton'];
    slots.forEach((id) => {
      const element = document.getElementById(id);
      if (element) {
        element.innerHTML = '';
      }
    });

    if (!appConfig.googleAuthEnabled || !appConfig.googleClientId) {
      resetGoogleHints('Google sign-in will appear here once GOOGLE_CLIENT_ID is configured.');
      return;
    }

    if (!window.google || !window.google.accounts || !window.google.accounts.id) {
      googleInitAttempts += 1;
      if (googleInitAttempts < 10) {
        window.setTimeout(renderGoogleButtons, 300);
      } else {
        resetGoogleHints('Google sign-in is temporarily unavailable. Please refresh and try again.');
      }
      return;
    }

    if (!googleInitialized) {
      window.google.accounts.id.initialize({
        client_id: appConfig.googleClientId,
        callback: async (response) => {
          try {
            await finalizeGoogleAuthRequest({ credential: response.credential });
          } catch (error) {
            alert(error.message || 'Google sign-in failed.');
          }
        }
      });
      googleInitialized = true;
    }

    slots.forEach((id) => {
      const element = document.getElementById(id);
      if (!element) {
        return;
      }

      window.google.accounts.id.renderButton(element, {
        theme: 'outline',
        size: 'large',
        shape: 'pill',
        width: 260,
        text: id === 'googleRegisterButton' ? 'signup_with' : 'signin_with'
      });
    });

    resetGoogleHints('Use your verified VIT Google account for a faster and more secure sign-in.');
  }

  function taskStatusLabel(status) {
    const labels = {
      open: 'Open',
      assigned: 'Assigned',
      'in-progress': 'In Progress',
      'awaiting-confirmation': 'Awaiting Confirmation',
      completed: 'Completed',
      cancelled: 'Cancelled'
    };

    return labels[status] || status;
  }

  function statusColor(status) {
    const colors = {
      open: 'secondary',
      assigned: 'info',
      'in-progress': 'primary',
      'awaiting-confirmation': 'warning',
      completed: 'success',
      cancelled: 'danger'
    };

    return colors[status] || 'secondary';
  }

  function categoryLabel(category) {
    const categories = {
      food: 'Food and Snacks',
      printouts: 'Printouts and Stationery',
      library: 'Library',
      package: 'Package Delivery',
      medical: 'Medical Store',
      grocery: 'Grocery and Essentials',
      other: 'Other'
    };

    return categories[category] || category;
  }

  function getLocationDisplay(location) {
    const locationMap = {
      MB: "Men's Hostel (MB)",
      TT: 'TT Hostel',
      CV: 'CV Raman Hostel',
      LH: 'Ladies Hostel',
      GH: 'Girls Hostel',
      SH: 'Srinivasa Hostel',
      'Mens Hostel A': 'Mens Hostel A',
      'Mens Hostel B': 'Mens Hostel B',
      'Mens Hostel C': 'Mens Hostel C',
      'Mens Hostel D': 'Mens Hostel D',
      'Mens Hostel E': 'Mens Hostel E',
      'Mens Hostel F': 'Mens Hostel F',
      'Mens Hostel G': 'Mens Hostel G',
      'Mens Hostel H': 'Mens Hostel H',
      'Mens Hostel J': 'Mens Hostel J',
      'Mens Hostel K': 'Mens Hostel K',
      'Mens Hostel L': 'Mens Hostel L',
      'Mens Hostel M': 'Mens Hostel M',
      'Mens Hostel N': 'Mens Hostel N',
      'Mens Hostel P': 'Mens Hostel P',
      'Mens Hostel Q': 'Mens Hostel Q',
      'Mens Hostel R': 'Mens Hostel R',
      'Mens Hostel S': 'Mens Hostel S',
      'Mens Hostel T': 'Mens Hostel T',
      'Ladies Hostel A': 'Ladies Hostel A',
      'Ladies Hostel B': 'Ladies Hostel B',
      'Ladies Hostel C': 'Ladies Hostel C',
      'Ladies Hostel D': 'Ladies Hostel D',
      'Ladies Hostel E': 'Ladies Hostel E',
      'Ladies Hostel F': 'Ladies Hostel F',
      'Ladies Hostel G': 'Ladies Hostel G',
      'Ladies Hostel H': 'Ladies Hostel H',
      'Ladies Hostel J': 'Ladies Hostel J',
      'Ladies Hostel K': 'Ladies Hostel K',
      'Ladies Hostel L': 'Ladies Hostel L'
    };

    return locationMap[location] || location;
  }

  function ratingValue(value) {
    return typeof value === 'number' ? value.toFixed(1) : 'N/A';
  }

  function cacheTasks(tasks) {
    tasks.forEach((task) => {
      taskCache.set(task._id, task);
    });
  }

  function setupNavigation() {
    document.getElementById('nav-home').addEventListener('click', (event) => {
      event.preventDefault();
      loadRequesterDashboard();
    });

    document.getElementById('nav-requester-dashboard').addEventListener('click', (event) => {
      event.preventDefault();
      loadRequesterDashboard();
    });

    document.getElementById('nav-helper-dashboard').addEventListener('click', (event) => {
      event.preventDefault();
      loadHelperDashboard();
    });

    document.getElementById('nav-tasks').addEventListener('click', (event) => {
      event.preventDefault();
      loadMyTasks();
    });

    document.getElementById('nav-leaderboard').addEventListener('click', (event) => {
      event.preventDefault();
      loadLeaderboardPage();
    });

    document.getElementById('nav-profile').addEventListener('click', (event) => {
      event.preventDefault();
      loadProfilePage();
    });

    document.getElementById('nav-logout').addEventListener('click', (event) => {
      event.preventDefault();
      logout();
    });
  }

  function setActiveNav(navId) {
    document.querySelectorAll('.nav-link').forEach((link) => link.classList.remove('active'));
    const activeLink = document.getElementById(navId);
    if (activeLink) {
      activeLink.classList.add('active');
    }
  }

  function showLoginPage() {
    currentTaskId = null;
    mainContent.innerHTML = `
      <section class="hero-shell mt-4">
        <div class="row align-items-center g-4 position-relative">
          <div class="col-lg-7">
            <p class="section-kicker mb-2">Student-powered campus help</p>
            <h1 class="display-5 fw-bold mb-3">Move faster across campus with secure, real student support.</h1>
            <p class="lead mb-4">Request pickups, deliveries, printouts, essentials, and quick help from fellow VIT students with clear cash-on-delivery estimates and private coordination built in.</p>
            <div class="d-flex flex-wrap gap-3">
              <button class="btn btn-warning btn-lg" data-action="show-login">
                <i class="bi bi-box-arrow-in-right"></i> Login
              </button>
              <button class="btn btn-outline-light btn-lg" data-action="show-register">
                <i class="bi bi-person-plus"></i> Create Account
              </button>
              <button class="btn btn-light btn-lg" data-action="show-forgot-password">
                <i class="bi bi-key"></i> Forgot Password
              </button>
            </div>
            <div class="welcome-spotlight">
              <div class="d-flex flex-wrap">
                <span class="pulse-chip"><i class="bi bi-shield-check"></i> Verified VIT email only</span>
                <span class="pulse-chip"><i class="bi bi-google"></i> Google sign-in supported</span>
                <span class="pulse-chip"><i class="bi bi-chat-dots"></i> Private task chat</span>
                <span class="pulse-chip"><i class="bi bi-cash-stack"></i> Cash on delivery only</span>
              </div>
              <div class="google-slot justify-content-start mt-3" id="googleHeroButton"></div>
              <p class="google-fallback text-start mt-2 mb-0" id="googleHeroHint"></p>
            </div>
          </div>
          <div class="col-lg-5">
            <div class="glass-panel p-4">
              <div class="row g-3">
                <div class="col-6">
                  <div class="hero-stat">
                    <small class="text-uppercase">Fast Flow</small>
                    <strong>3 Steps</strong>
                    <span>Post, match, confirm</span>
                  </div>
                </div>
                <div class="col-6">
                  <div class="hero-stat">
                    <small class="text-uppercase">Safer Auth</small>
                    <strong>2 Modes</strong>
                    <span>Password or Google</span>
                  </div>
                </div>
                <div class="col-12">
                  <div class="card pulse-card bg-white text-dark">
                    <div class="card-body">
                      <h5 class="mb-3">Campus Pulse</h5>
                      <div class="d-flex justify-content-between align-items-center mb-2">
                        <span>Food and snack runs</span>
                        <strong>High demand</strong>
                      </div>
                      <div class="progress mb-3" style="height: 10px;">
                        <div class="progress-bar bg-warning" style="width: 82%"></div>
                      </div>
                      <div class="d-flex justify-content-between align-items-center mb-2">
                        <span>Printout errands</span>
                        <strong>Steady</strong>
                      </div>
                      <div class="progress mb-3" style="height: 10px;">
                        <div class="progress-bar" style="width: 64%"></div>
                      </div>
                      <div class="d-flex justify-content-between align-items-center">
                        <span>Hostel deliveries</span>
                        <strong>Popular at night</strong>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
      <section class="mt-4">
        <div class="row g-4">
          <div class="col-md-4">
            <div class="card feature-card h-100">
              <div class="card-body">
                <div class="feature-icon mb-3"><i class="bi bi-lightning-charge"></i></div>
                <h5>Quick Requests</h5>
                <p class="text-muted mb-0">Create a campus errand in minutes and match with helpers who are already moving around VIT.</p>
              </div>
            </div>
          </div>
          <div class="col-md-4">
            <div class="card feature-card h-100">
              <div class="card-body">
                <div class="feature-icon mb-3"><i class="bi bi-lock"></i></div>
                <h5>Safer Sign-In</h5>
                <p class="text-muted mb-0">Use stronger passwords, recover access securely, or sign in with your verified Google student account.</p>
              </div>
            </div>
          </div>
          <div class="col-md-4">
            <div class="card feature-card h-100">
              <div class="card-body">
                <div class="feature-icon mb-3"><i class="bi bi-stars"></i></div>
                <h5>Less Friction</h5>
                <p class="text-muted mb-0">Chat privately, share an estimate up front, and confirm the task only when the delivery is actually done.</p>
              </div>
            </div>
          </div>
        </div>
      </section>
    `;

    renderGoogleButtons();
  }

  async function verifyToken(token) {
    try {
      const response = await fetch('/api/auth/verify', {
        headers: { Authorization: `Bearer ${token}` }
      });

      if (!response.ok) {
        localStorage.removeItem('token');
        showLoginPage();
        return;
      }

      const payload = await response.json();
      setSession(payload);
      showDashboard();
    } catch (error) {
      console.error('Token verification failed:', error);
      showLoginPage();
    }
  }

  function showDashboard() {
    loadRequesterDashboard();
  }

  function requesterStatsMarkup() {
    return `
      <div class="card mb-3">
        <div class="card-body">
          <h5>Your Stats</h5>
          <p><i class="bi bi-star-fill text-warning"></i> Rating: ${ratingValue(currentUser.rating)}</p>
          <p><i class="bi bi-trophy-fill text-warning"></i> Points: ${currentUser.points || 0}</p>
          <p><i class="bi bi-check-circle-fill text-success"></i> Tasks Completed: ${currentUser.tasksCompleted || 0}</p>
        </div>
      </div>
    `;
  }

  function helperStatsMarkup() {
    return `
      <div class="card mb-3">
        <div class="card-body">
          <h5>Your Helper Stats</h5>
          <p><i class="bi bi-star-fill text-warning"></i> Rating: ${ratingValue(currentUser.rating)}</p>
          <p><i class="bi bi-trophy-fill text-warning"></i> Points: ${currentUser.points || 0}</p>
          <p><i class="bi bi-check-circle-fill text-success"></i> Tasks Helped: ${currentUser.tasksHelped || 0}</p>
        </div>
      </div>
    `;
  }

  function requesterSupportMarkup() {
    return `
      <div class="card mb-3">
        <div class="card-body">
          <h5>Request Checklist</h5>
          <div class="small text-muted mb-2">Helpful requests usually include:</div>
          <div class="small mb-2"><i class="bi bi-check2-circle text-success"></i> Exact pickup spot and destination</div>
          <div class="small mb-2"><i class="bi bi-check2-circle text-success"></i> Clear item details or quantity</div>
          <div class="small mb-2"><i class="bi bi-check2-circle text-success"></i> A realistic cash estimate</div>
          <div class="small"><i class="bi bi-check2-circle text-success"></i> A deadline that gives helpers time to respond</div>
        </div>
      </div>
    `;
  }

  function helperPulseMarkup() {
    return `
      <div class="card mb-3">
        <div class="card-body">
          <h5>Helper Flow</h5>
          <div class="d-flex align-items-center mb-2">
            <span class="badge bg-primary me-2">1</span>
            <small>Accept a task you can complete soon.</small>
          </div>
          <div class="d-flex align-items-center mb-2">
            <span class="badge bg-primary me-2">2</span>
            <small>Use chat to confirm item details and meetup point.</small>
          </div>
          <div class="d-flex align-items-center mb-2">
            <span class="badge bg-primary me-2">3</span>
            <small>Collect cash on delivery outside the app.</small>
          </div>
          <div class="d-flex align-items-center">
            <span class="badge bg-primary me-2">4</span>
            <small>Mark delivered so the requester can confirm.</small>
          </div>
        </div>
      </div>
    `;
  }

  function helperTipsMarkup() {
    return `
      <div class="card mb-3">
        <div class="card-body">
          <h5>Helper Tips</h5>
          <div class="small mb-2"><i class="bi bi-geo-alt text-primary"></i> Keep your work spot updated so requests feel relevant.</div>
          <div class="small mb-2"><i class="bi bi-cash text-primary"></i> Treat the listed estimate as guidance, not a locked bill.</div>
          <div class="small mb-2"><i class="bi bi-chat-dots text-primary"></i> Ask for missing product details before you start moving.</div>
          <div class="small"><i class="bi bi-shield-check text-primary"></i> Only task participants can see the private chat.</div>
        </div>
      </div>
    `;
  }

  async function loadRequesterDashboard() {
    setActiveNav('nav-home');
    mainContent.innerHTML = `
      <div class="row">
        <div class="col-md-8">
          <h3>My Requested Tasks</h3>
          <div id="requestedTasksList"></div>
        </div>
        <div class="col-md-4">
          ${requesterStatsMarkup()}
          <button class="btn btn-success btn-lg w-100 mb-3" data-action="show-create-task">
            <i class="bi bi-plus-circle"></i> Request Help
          </button>
          ${requesterSupportMarkup()}
        </div>
      </div>
    `;

    await loadRequestedTasks();
  }

  function renderTaskButtons(task, role) {
    const buttons = [];

    if (role === 'helper-available') {
      buttons.push(`
        <button class="btn btn-primary mt-3" data-action="accept-task" data-task-id="${escapeAttribute(task._id)}">
          <i class="bi bi-check-circle"></i> Accept Task
        </button>
      `);
      return buttons.join('');
    }

    buttons.push(`
      <button class="btn btn-primary btn-sm" data-action="open-chat" data-task-id="${escapeAttribute(task._id)}">
        <i class="bi bi-chat"></i> Chat
      </button>
    `);

    if (role === 'helper') {
      if (task.status === 'assigned') {
        buttons.push(`
          <button class="btn btn-success btn-sm" data-action="mark-in-progress" data-task-id="${escapeAttribute(task._id)}">
            <i class="bi bi-play"></i> Start Task
          </button>
        `);
      }

      if (task.status === 'in-progress') {
        buttons.push(`
          <button class="btn btn-success btn-sm" data-action="mark-completed" data-task-id="${escapeAttribute(task._id)}">
            <i class="bi bi-check-circle"></i> Mark Delivered
          </button>
        `);
      }

      if (task.status === 'awaiting-confirmation') {
        buttons.push('<span class="badge bg-warning text-dark">Waiting for requester confirmation</span>');
      }

      if (task.status === 'completed' && !task.requesterRating) {
        buttons.push(`
          <button class="btn btn-warning btn-sm" data-action="rate-requester" data-task-id="${escapeAttribute(task._id)}">
            <i class="bi bi-star"></i> Rate Requester
          </button>
        `);
      }
    }

    if (role === 'requester') {
      if (task.status === 'awaiting-confirmation') {
        buttons.push(`
          <button class="btn btn-success btn-sm" data-action="confirm-delivery" data-task-id="${escapeAttribute(task._id)}">
            <i class="bi bi-check-circle"></i> Confirm Delivery
          </button>
        `);
      }

      if (task.status === 'completed' && !task.helperRating) {
        buttons.push(`
          <button class="btn btn-warning btn-sm" data-action="rate-helper" data-task-id="${escapeAttribute(task._id)}">
            <i class="bi bi-star"></i> Rate Helper
          </button>
        `);
      }
    }

    return buttons.join('\n');
  }

  function renderTaskCard(task, role) {
    const requesterName = task.requesterId && task.requesterId.name ? escapeHtml(task.requesterId.name) : 'Unknown';
    const helperName = task.helperId && task.helperId.name ? escapeHtml(task.helperId.name) : 'Unknown';
    const notes = [];

    if (task.helperId && role === 'requester') {
      notes.push(`<small><i class="bi bi-person"></i> Helper: ${helperName} (${ratingValue(task.helperId.rating)})</small>`);
    }

    if (task.requesterId && (role === 'helper' || role === 'helper-available')) {
      notes.push(`<small><i class="bi bi-person"></i> Requester: ${requesterName} (${ratingValue(task.requesterId.rating)})</small>`);
    }

    if (task.availableHelpers && role === 'helper-available') {
      notes.push(`<small><i class="bi bi-people"></i> Estimated helpers nearby: ${task.availableHelpers}</small>`);
    }

    if (task.status === 'awaiting-confirmation') {
      notes.push('<small class="text-warning">This task is waiting for requester confirmation before it is archived.</small>');
    }

    if (task.status === 'cancelled' && task.cancelReason) {
      notes.push(`<small class="text-danger">${escapeHtml(task.cancelReason)}</small>`);
    }

    return `
      <div class="card task-card mb-3">
        <div class="card-body">
          <div class="d-flex justify-content-between align-items-start">
            <h5 class="card-title mb-1">${escapeHtml(task.title)}</h5>
            <div>
              <span class="category-badge">${escapeHtml(categoryLabel(task.category))}</span>
              <span class="badge bg-${statusColor(task.status)} ms-2">${escapeHtml(taskStatusLabel(task.status))}</span>
            </div>
          </div>
          <p class="card-text">${escapeHtml(task.description || '')}</p>
          <div class="row mt-2">
            <div class="col-6">
              <small><i class="bi bi-geo-alt"></i> From: ${escapeHtml(task.location)}</small>
            </div>
            <div class="col-6">
              <small><i class="bi bi-flag"></i> To: ${escapeHtml(getLocationDisplay(task.destination))}</small>
            </div>
          </div>
          <div class="row mt-2">
            <div class="col-6">
              <strong>Est. cash: ${formatMoney(task.estimatedAmount)}</strong>
            </div>
            <div class="col-6">
              <small>Category: ${escapeHtml(categoryLabel(task.category))}</small>
            </div>
          </div>
          ${notes.length ? `<div class="mt-2">${notes.join('<br>')}</div>` : ''}
          <div class="mt-3 d-flex flex-wrap gap-2">
            ${renderTaskButtons(task, role)}
          </div>
          ${task.completedAt ? `
            <small class="text-muted mt-2 d-block">
              Completed on: ${escapeHtml(new Date(task.completedAt).toLocaleString())}
            </small>
          ` : ''}
        </div>
      </div>
    `;
  }

  async function loadRequestedTasks() {
    try {
      const response = await fetch('/api/tasks/my-requested', {
        headers: authHeaders()
      });

      if (!response.ok) {
        throw new Error('Failed to fetch your requested tasks');
      }

      const tasks = await response.json();
      cacheTasks(tasks);
      const tasksList = document.getElementById('requestedTasksList');

      if (!tasks.length) {
        tasksList.innerHTML = '<p class="text-muted">You have not requested any tasks yet.</p>';
        return;
      }

      tasksList.innerHTML = tasks.map((task) => renderTaskCard(task, 'requester')).join('');
    } catch (error) {
      console.error('Error loading requested tasks:', error);
      document.getElementById('requestedTasksList').innerHTML = '<div class="alert alert-danger">Unable to load your tasks right now.</div>';
    }
  }

  async function loadHelperDashboard() {
    setActiveNav('nav-helper-dashboard');
    mainContent.innerHTML = `
      <div class="text-center mt-5">
        <div class="spinner-border text-primary" role="status">
          <span class="visually-hidden">Loading...</span>
        </div>
        <p class="mt-3">Loading helper dashboard...</p>
      </div>
    `;

    try {
      const [openResponse, helpingResponse] = await Promise.all([
        fetch('/api/tasks/open', { headers: authHeaders() }),
        fetch('/api/tasks/my-helping', { headers: authHeaders() })
      ]);

      if (!openResponse.ok || !helpingResponse.ok) {
        throw new Error('Failed to fetch helper tasks');
      }

      const [openTasks, helpingTasks] = await Promise.all([
        openResponse.json(),
        helpingResponse.json()
      ]);

      cacheTasks(openTasks);
      cacheTasks(helpingTasks);

      mainContent.innerHTML = `
        <div class="row">
          <div class="col-md-8">
            <h3>Available Tasks Across Campus</h3>
            <p class="text-muted mb-3">Current helper work spot: ${escapeHtml(getLocationDisplay(currentUser.helperWorkSpot))}</p>
            <div id="availableTasksList" class="mb-4"></div>
            <h3 class="mt-4">Currently Helping</h3>
            <div id="currentlyHelpingList"></div>
          </div>
          <div class="col-md-4">
            ${helperStatsMarkup()}
            ${helperPulseMarkup()}
            ${helperTipsMarkup()}
          </div>
        </div>
      `;

      const availableTasksList = document.getElementById('availableTasksList');
      const currentlyHelpingList = document.getElementById('currentlyHelpingList');

      availableTasksList.innerHTML = openTasks.length
        ? openTasks.map((task) => renderTaskCard(task, 'helper-available')).join('')
        : '<p class="text-muted">No open tasks are available right now.</p>';

      currentlyHelpingList.innerHTML = helpingTasks.length
        ? helpingTasks.map((task) => renderTaskCard(task, 'helper')).join('')
        : '<p class="text-muted">You are not helping with any tasks currently.</p>';
    } catch (error) {
      console.error('Error loading helper dashboard:', error);
      mainContent.innerHTML = `
        <div class="alert alert-danger">
          <h5>Error Loading Dashboard</h5>
          <p>${escapeHtml(error.message)}</p>
          <button class="btn btn-primary mt-2" data-action="retry-helper-dashboard">Try Again</button>
        </div>
      `;
    }
  }

  async function loadMyTasks() {
    setActiveNav('nav-tasks');
    mainContent.innerHTML = `
      <h3>My Tasks</h3>
      <ul class="nav nav-tabs mb-3">
        <li class="nav-item">
          <a class="nav-link active" data-bs-toggle="tab" href="#requested">Requested by Me</a>
        </li>
        <li class="nav-item">
          <a class="nav-link" data-bs-toggle="tab" href="#helping">Helping Others</a>
        </li>
        <li class="nav-item">
          <a class="nav-link" data-bs-toggle="tab" href="#completed">Completed</a>
        </li>
      </ul>
      <div class="tab-content">
        <div class="tab-pane active" id="requested">
          <div id="requestedTasksTab"></div>
        </div>
        <div class="tab-pane" id="helping">
          <div id="helpingTasksTab"></div>
        </div>
        <div class="tab-pane" id="completed">
          <div id="completedTasksTab"></div>
        </div>
      </div>
    `;

    try {
      const response = await fetch('/api/tasks/my-tasks', {
        headers: authHeaders()
      });

      if (!response.ok) {
        throw new Error('Failed to fetch tasks');
      }

      const tasks = await response.json();
      cacheTasks(tasks.requested || []);
      cacheTasks(tasks.helping || []);
      cacheTasks(tasks.completed || []);

      document.getElementById('requestedTasksTab').innerHTML = tasks.requested && tasks.requested.length
        ? tasks.requested.map((task) => renderTaskCard(task, 'requester')).join('')
        : '<p class="text-muted">No requested tasks.</p>';

      document.getElementById('helpingTasksTab').innerHTML = tasks.helping && tasks.helping.length
        ? tasks.helping.map((task) => renderTaskCard(task, 'helper')).join('')
        : '<p class="text-muted">No tasks you are helping with.</p>';

      document.getElementById('completedTasksTab').innerHTML = tasks.completed && tasks.completed.length
        ? tasks.completed.map((task) => {
            const role = task.requesterId && task.requesterId._id === currentUser.id ? 'requester' : 'helper';
            return renderTaskCard(task, role);
          }).join('')
        : '<p class="text-muted">No completed tasks.</p>';
    } catch (error) {
      console.error('Error loading tasks:', error);
      mainContent.innerHTML = '<div class="alert alert-danger">Unable to load your task history.</div>';
    }
  }

  async function loadLeaderboardPage() {
    setActiveNav('nav-leaderboard');

    try {
      const response = await fetch('/api/leaderboard', {
        headers: authHeaders()
      });

      if (!response.ok) {
        throw new Error('Failed to fetch leaderboard');
      }

      const leaders = await response.json();

      mainContent.innerHTML = `
        <h3>Leaderboard - Top Helpers</h3>
        <p class="text-muted">Monthly rewards for top performers</p>
        <div class="card">
          <div class="card-body">
            ${leaders.length ? leaders.map((user, index) => `
              <div class="leaderboard-item">
                <div class="leaderboard-rank">${index + 1}</div>
                <div class="flex-grow-1">
                  <strong>${escapeHtml(user.name)}</strong>
                  <br>
                  <small>Rating: ${ratingValue(user.rating)} | Tasks: ${escapeHtml(String(user.tasksHelped || 0))}</small>
                </div>
                <div class="text-warning">
                  <strong>${escapeHtml(String(user.points || 0))} pts</strong>
                </div>
              </div>
            `).join('') : '<p class="text-muted">No data available.</p>'}
          </div>
        </div>
      `;
    } catch (error) {
      console.error('Error loading leaderboard:', error);
      mainContent.innerHTML = '<div class="alert alert-danger">Unable to load leaderboard data.</div>';
    }
  }

  function loadProfilePage() {
    setActiveNav('nav-profile');
    const destinationOptions = document.getElementById('taskDestination').innerHTML;
    mainContent.innerHTML = `
      <div class="row">
        <div class="col-md-4">
          <div class="card">
            <div class="card-body text-center">
              <i class="bi bi-person-circle" style="font-size: 5rem; color: var(--vit-blue);"></i>
              <h4>${escapeHtml(currentUser.name)}</h4>
              <p class="text-muted">${escapeHtml(currentUser.email)}</p>
              <p><strong>Reg No:</strong> ${escapeHtml(currentUser.regNumber)}</p>
            </div>
          </div>
        </div>
        <div class="col-md-8">
          <div class="card">
            <div class="card-body">
              <h5>Profile Details</h5>
              <table class="table">
                <tr>
                  <td><strong>Phone:</strong></td>
                  <td>${escapeHtml(currentUser.phone)}</td>
                </tr>
                <tr>
                  <td><strong>Home Building:</strong></td>
                  <td>${escapeHtml(getLocationDisplay(currentUser.building))}</td>
                </tr>
                <tr>
                  <td><strong>Helper Work Spot:</strong></td>
                  <td>${escapeHtml(getLocationDisplay(currentUser.helperWorkSpot))}</td>
                </tr>
                <tr>
                  <td><strong>Gender:</strong></td>
                  <td>${escapeHtml(currentUser.gender)}</td>
                </tr>
                <tr>
                  <td><strong>Member Since:</strong></td>
                  <td>${escapeHtml(new Date(currentUser.createdAt).toLocaleDateString())}</td>
                </tr>
              </table>
              <hr>
              <h6>Update Helper Work Spot</h6>
              <div class="row g-2 align-items-end">
                <div class="col-md-8">
                  <label for="helperWorkSpotSelect" class="form-label">Current work spot</label>
                  <select class="form-control" id="helperWorkSpotSelect">
                    ${destinationOptions}
                  </select>
                </div>
                <div class="col-md-4">
                  <button class="btn btn-primary w-100" data-action="update-helper-work-spot">
                    Save Work Spot
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    document.getElementById('helperWorkSpotSelect').value = currentUser.helperWorkSpot || currentUser.building;
  }

  async function handleApiError(response, fallbackMessage) {
    try {
      const payload = await response.json();
      return payload.error || fallbackMessage;
    } catch (error) {
      return fallbackMessage;
    }
  }

  async function acceptTask(taskId) {
    const response = await fetch(`/api/tasks/${taskId}/accept`, {
      method: 'POST',
      headers: authHeaders()
    });

    if (!response.ok) {
      throw new Error(await handleApiError(response, 'Unable to accept the task'));
    }

    await loadHelperDashboard();
    alert('Task accepted successfully.');
  }

  async function markInProgress(taskId) {
    const response = await fetch(`/api/tasks/${taskId}/in-progress`, {
      method: 'POST',
      headers: authHeaders()
    });

    if (!response.ok) {
      throw new Error(await handleApiError(response, 'Unable to start the task'));
    }

    await loadHelperDashboard();
    alert('Task marked as in progress.');
  }

  async function markCompleted(taskId) {
    const response = await fetch(`/api/tasks/${taskId}/complete`, {
      method: 'POST',
      headers: authHeaders()
    });

    if (!response.ok) {
      throw new Error(await handleApiError(response, 'Unable to mark the task as delivered'));
    }

    await loadHelperDashboard();
    alert('Task marked as delivered. Waiting for requester confirmation.');
  }

  async function confirmDelivery(taskId) {
    const response = await fetch(`/api/tasks/${taskId}/confirm`, {
      method: 'POST',
      headers: authHeaders()
    });

    if (!response.ok) {
      throw new Error(await handleApiError(response, 'Unable to confirm delivery'));
    }

    await verifyToken(localStorage.getItem('token'));
    await loadRequesterDashboard();
    alert('Delivery confirmed and task archived.');
  }

  async function updateHelperWorkSpot() {
    const helperWorkSpot = document.getElementById('helperWorkSpotSelect').value;
    const response = await fetch('/api/profile/helper-work-spot', {
      method: 'PATCH',
      headers: Object.assign({ 'Content-Type': 'application/json' }, authHeaders()),
      body: JSON.stringify({ helperWorkSpot })
    });

    if (!response.ok) {
      throw new Error(await handleApiError(response, 'Unable to update helper work spot'));
    }

    const data = await response.json();
    setSession(data);
    loadProfilePage();
    alert('Helper work spot updated successfully.');
  }

  function resetRatingModal(taskId, forUser, title) {
    document.querySelectorAll('#ratingStars i').forEach((star) => {
      star.className = 'bi bi-star';
    });
    document.getElementById('selectedRating').value = '';
    document.getElementById('feedback').value = '';
    document.getElementById('ratingTaskId').value = taskId;
    document.getElementById('ratingForUser').value = forUser;
    document.getElementById('ratingModalLabel').textContent = title;
    ratingModal.show();
  }

  function appendChatMessage(message) {
    const container = document.getElementById('chatMessages');
    const wrapper = document.createElement('div');
    const senderId = typeof message.senderId === 'object' ? message.senderId._id : message.senderId;
    const senderName = typeof message.senderId === 'object' ? message.senderId.name : message.senderName;

    wrapper.className = `message ${senderId === currentUser.id ? 'sent' : 'received'}`;

    const nameElement = document.createElement('strong');
    nameElement.textContent = `${senderName}:`;

    const bodyElement = document.createElement('p');
    bodyElement.textContent = message.message;

    const timeElement = document.createElement('small');
    timeElement.className = 'text-muted';
    timeElement.textContent = new Date(message.createdAt || Date.now()).toLocaleTimeString();

    wrapper.appendChild(nameElement);
    wrapper.appendChild(bodyElement);
    wrapper.appendChild(timeElement);
    container.appendChild(wrapper);
    container.scrollTop = container.scrollHeight;
  }

  function displayChatMessages(messages) {
    const container = document.getElementById('chatMessages');
    container.innerHTML = '';
    messages.forEach((message) => appendChatMessage(message));
  }

  function initializeSocket() {
    if (socket) {
      return;
    }

    socket = io({
      auth: {
        token: localStorage.getItem('token')
      }
    });

    socket.on('new-message', (message) => {
      if (currentTaskId === message.taskId) {
        appendChatMessage(message);
      }
    });

    socket.on('chat-error', (payload) => {
      if (payload && payload.error) {
        alert(payload.error);
      }
    });

    socket.on('connect_error', (error) => {
      console.error('Socket connection failed:', error);
    });
  }

  function joinTaskRoom(taskId) {
    return new Promise((resolve, reject) => {
      socket.emit('join-task', taskId, (result) => {
        if (result && result.ok) {
          resolve();
        } else {
          reject(new Error(result && result.error ? result.error : 'Unable to join chat'));
        }
      });
    });
  }

  async function openChat(taskId) {
    const task = taskCache.get(taskId);
    currentTaskId = taskId;
    document.getElementById('chatTaskTitle').textContent = `Chat - ${task ? task.title : 'Task Chat'}`;

    const response = await fetch(`/api/chat/${taskId}`, {
      headers: authHeaders()
    });

    if (!response.ok) {
      throw new Error(await handleApiError(response, 'Unable to load chat history'));
    }

    const messages = await response.json();
    displayChatMessages(messages);
    initializeSocket();
    await joinTaskRoom(taskId);
    chatModal.show();
  }

  async function submitRating(event) {
    event.preventDefault();

    const taskId = document.getElementById('ratingTaskId').value;
    const rating = document.getElementById('selectedRating').value;
    const feedback = document.getElementById('feedback').value;
    const forUser = document.getElementById('ratingForUser').value;

    if (!rating) {
      alert('Please select a rating.');
      return;
    }

    const response = await fetch(`/api/tasks/${taskId}/rate`, {
      method: 'POST',
      headers: Object.assign({ 'Content-Type': 'application/json' }, authHeaders()),
      body: JSON.stringify({
        rating: Number(rating),
        feedback,
        forUser
      })
    });

    if (!response.ok) {
      alert(await handleApiError(response, 'Unable to submit the rating'));
      return;
    }

    ratingModal.hide();
    if (forUser === 'helper') {
      await loadRequesterDashboard();
    } else {
      await loadHelperDashboard();
    }
    alert('Rating submitted successfully.');
  }

  async function updateHelperCount() {
    const destination = document.getElementById('taskDestination').value;
    if (!destination) {
      document.getElementById('helperCount').textContent = '0';
      return;
    }

    try {
      const response = await fetch(`/api/helpers/count?building=${encodeURIComponent(destination)}`, {
        headers: authHeaders()
      });

      if (!response.ok) {
        throw new Error('Unable to fetch helper count');
      }

      const payload = await response.json();
      document.getElementById('helperCount').textContent = payload.count;
    } catch (error) {
      console.error('Error fetching helper count:', error);
      document.getElementById('helperCount').textContent = '0';
    }
  }

  function openForgotPasswordModal() {
    loginModal.hide();
    forgotPasswordModal.show();
  }

  function bindForms() {
    document.getElementById('showRegister').addEventListener('click', (event) => {
      event.preventDefault();
      loginModal.hide();
      registerModal.show();
      renderGoogleButtons();
    });

    document.getElementById('showLogin').addEventListener('click', (event) => {
      event.preventDefault();
      registerModal.hide();
      loginModal.show();
      renderGoogleButtons();
    });

    document.getElementById('showForgotPassword').addEventListener('click', (event) => {
      event.preventDefault();
      openForgotPasswordModal();
    });

    document.getElementById('loginForm').addEventListener('submit', async (event) => {
      event.preventDefault();

      const payload = {
        email: document.getElementById('loginEmail').value,
        password: document.getElementById('loginPassword').value
      };

      try {
        const response = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });

        if (!response.ok) {
          alert(await handleApiError(response, 'Login failed'));
          return;
        }

        const data = await response.json();
        localStorage.setItem('token', data.token);
        setSession(data);
        loginModal.hide();
        showDashboard();
      } catch (error) {
        console.error('Login error:', error);
        alert('Login failed. Please try again.');
      }
    });

    document.getElementById('registerForm').addEventListener('submit', async (event) => {
      event.preventDefault();

      const payload = {
        name: document.getElementById('regName').value,
        email: document.getElementById('regEmail').value,
        regNumber: document.getElementById('regNumber').value,
        phone: document.getElementById('regPhone').value,
        gender: document.getElementById('regGender').value,
        building: document.getElementById('regBuilding').value,
        password: document.getElementById('regPassword').value
      };

      try {
        const response = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });

        if (!response.ok) {
          alert(await handleApiError(response, 'Registration failed'));
          return;
        }

        const data = await response.json();
        localStorage.setItem('token', data.token);
        setSession(data);
        registerModal.hide();
        showDashboard();
        alert('Registration successful.');
      } catch (error) {
        console.error('Registration error:', error);
        alert('Registration failed. Please try again.');
      }
    });

    document.getElementById('forgotPasswordForm').addEventListener('submit', async (event) => {
      event.preventDefault();

      const newPassword = document.getElementById('forgotNewPassword').value;
      const confirmPassword = document.getElementById('forgotConfirmPassword').value;

      if (newPassword !== confirmPassword) {
        alert('The new passwords do not match.');
        return;
      }

      try {
        const response = await fetch('/api/auth/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: document.getElementById('forgotEmail').value,
            regNumber: document.getElementById('forgotRegNumber').value,
            phone: document.getElementById('forgotPhone').value,
            newPassword
          })
        });

        if (!response.ok) {
          alert(await handleApiError(response, 'Unable to reset password'));
          return;
        }

        forgotPasswordModal.hide();
        loginModal.show();
        alert('Password reset successful. Please log in with your new password.');
      } catch (error) {
        console.error('Forgot password error:', error);
        alert('Unable to reset password right now.');
      }
    });

    document.getElementById('googleProfileForm').addEventListener('submit', async (event) => {
      event.preventDefault();

      if (!pendingGoogleCredential) {
        alert('Google sign-in session expired. Please try again.');
        googleProfileModal.hide();
        return;
      }

      try {
        await finalizeGoogleAuthRequest({
          credential: pendingGoogleCredential,
          profile: {
            name: document.getElementById('googleProfileName').value,
            regNumber: document.getElementById('googleProfileRegNumber').value,
            phone: document.getElementById('googleProfilePhone').value,
            gender: document.getElementById('googleProfileGender').value,
            building: document.getElementById('googleProfileBuilding').value
          }
        });
      } catch (error) {
        console.error('Google profile completion error:', error);
        alert(error.message || 'Unable to complete Google sign-in.');
      }
    });

    document.getElementById('createTaskForm').addEventListener('submit', async (event) => {
      event.preventDefault();

      const payload = {
        title: document.getElementById('taskTitle').value,
        category: document.getElementById('taskCategory').value,
        description: document.getElementById('taskDescription').value,
        location: document.getElementById('taskLocation').value,
        destination: document.getElementById('taskDestination').value,
        estimatedAmount: parseFloat(document.getElementById('taskAmount').value),
        timeDeadline: document.getElementById('taskDeadline').value
      };

      try {
        const response = await fetch('/api/tasks', {
          method: 'POST',
          headers: Object.assign({ 'Content-Type': 'application/json' }, authHeaders()),
          body: JSON.stringify(payload)
        });

        if (!response.ok) {
          alert(await handleApiError(response, 'Unable to create task'));
          return;
        }

        createTaskModal.hide();
        await verifyToken(localStorage.getItem('token'));
        await loadRequesterDashboard();
        alert('Task created successfully.');
      } catch (error) {
        console.error('Task creation error:', error);
        alert('Unable to create task right now.');
      }
    });

    document.getElementById('ratingForm').addEventListener('submit', submitRating);
    document.getElementById('taskDestination').addEventListener('change', updateHelperCount);
    document.getElementById('sendMessage').addEventListener('click', async () => {
      const input = document.getElementById('chatInput');
      const message = input.value.trim();

      if (!message || !currentTaskId || !socket) {
        return;
      }

      await new Promise((resolve) => {
        socket.emit('send-message', { taskId: currentTaskId, message }, (result) => {
          if (!result || !result.ok) {
            alert(result && result.error ? result.error : 'Unable to send message');
          } else {
            input.value = '';
          }
          resolve();
        });
      });
    });

    document.querySelectorAll('#ratingStars i').forEach((star) => {
      star.addEventListener('click', function () {
        const rating = Number(this.dataset.rating);
        document.getElementById('selectedRating').value = rating;

        document.querySelectorAll('#ratingStars i').forEach((candidate, index) => {
          candidate.className = index < rating ? 'bi bi-star-fill' : 'bi bi-star';
        });
      });
    });
  }

  async function handleMainContentClick(event) {
    const actionElement = event.target.closest('[data-action]');
    if (!actionElement) {
      return;
    }

    const action = actionElement.dataset.action;
    const taskId = actionElement.dataset.taskId;

    try {
      if (action === 'show-login') {
        loginModal.show();
        renderGoogleButtons();
        return;
      }

      if (action === 'show-register') {
        registerModal.show();
        renderGoogleButtons();
        return;
      }

      if (action === 'show-forgot-password') {
        openForgotPasswordModal();
        return;
      }

      if (action === 'show-create-task') {
        await updateHelperCount();
        createTaskModal.show();
        return;
      }

      if (action === 'update-helper-work-spot') {
        await updateHelperWorkSpot();
        return;
      }

      if (action === 'retry-helper-dashboard') {
        await loadHelperDashboard();
        return;
      }

      if (action === 'accept-task') {
        await acceptTask(taskId);
        return;
      }

      if (action === 'mark-in-progress') {
        await markInProgress(taskId);
        return;
      }

      if (action === 'mark-completed') {
        await markCompleted(taskId);
        return;
      }

      if (action === 'confirm-delivery') {
        await confirmDelivery(taskId);
        return;
      }

      if (action === 'open-chat') {
        await openChat(taskId);
        return;
      }

      if (action === 'rate-helper') {
        resetRatingModal(taskId, 'helper', 'Rate the Helper');
        return;
      }

      if (action === 'rate-requester') {
        resetRatingModal(taskId, 'requester', 'Rate the Requester');
        return;
      }

    } catch (error) {
      console.error('Action error:', error);
      alert(error.message || 'Something went wrong.');
    }
  }

  function logout() {
    localStorage.removeItem('token');
    currentUser = null;
    appConfig = Object.assign({}, appConfig, { googleAuthEnabled: appConfig.googleAuthEnabled, googleClientId: appConfig.googleClientId });
    currentTaskId = null;
    pendingGoogleCredential = null;
    taskCache.clear();

    if (socket) {
      socket.disconnect();
      socket = null;
    }

    showLoginPage();
  }

  async function init() {
    setupNavigation();
    bindForms();
    mainContent.addEventListener('click', (event) => {
      handleMainContentClick(event);
    });

    await loadPublicConfig();
    renderGoogleButtons();

    const token = localStorage.getItem('token');
    if (token) {
      verifyToken(token);
    } else {
      showLoginPage();
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
