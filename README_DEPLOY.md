# Deploy (Zero Budget)

This project is a Node.js + Express app with a MongoDB backend. GitHub Pages cannot host it (Pages is static-only). Use a free backend host and a free MongoDB tier.

## Option A: Render (Recommended)

### 1) Push to GitHub
- Put this repository on GitHub (public or private).

### 2) Create a free MongoDB Atlas database
1. Create a cluster (free/shared tier is fine).
2. Create a database user + password.
3. Network Access:
   - Quick start: allow `0.0.0.0/0` (you can tighten later).
4. Copy the connection string and set it as `MONGODB_URI`.

### 3) Create a Render Web Service from GitHub
1. Render dashboard → New → Web Service.
2. Connect the GitHub repo and select it.
3. Settings:
   - Build Command: `npm ci`
   - Start Command: `npm start`
4. Add environment variables:
   - `JWT_SECRET` = long random string
   - `MONGODB_URI` = your Atlas connection string
   - `GOOGLE_CLIENT_ID` = your Google OAuth client id (next step)
5. Deploy. You will get a URL like `https://<name>.onrender.com`.

### 4) Enable Google Sign-In for the Render URL
1. Google Cloud Console → APIs & Services → Credentials.
2. Create an OAuth Client ID (Web application).
3. Authorized JavaScript origins:
   - `https://<name>.onrender.com`
   - Optional local dev: `http://localhost:3000`
4. Copy the client id into Render as `GOOGLE_CLIENT_ID`.
5. Render → Manual Deploy → Deploy latest commit (or restart service).

### 5) Smoke test
- Open `https://<name>.onrender.com`
- Register / Login
- Google sign-in button should appear once `GOOGLE_CLIENT_ID` is set
- Create task uses only “Approximate Cash Needed”
- Completed tasks do not show on active dashboards (but appear in “My Tasks” history)

## Notes
- Free Render services can “sleep” when idle; first open may be slower. This is expected on free tier.
- Do not commit secrets to GitHub.
