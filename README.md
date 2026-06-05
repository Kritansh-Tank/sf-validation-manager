# SF ValidManager

A full-stack web application to manage Salesforce Account validation rules without touching Salesforce Setup.

---

## User Interface

### Login Page

![Login Page](./assets/login.png)

### Dashboard

![Dashboard](./assets/dashboard.png)

---

## Features

- 🔐 **OAuth 2.0 Login** — Secure Salesforce login via PKCE Authorization Code Flow
- 📋 **View Validation Rules** — Fetches all Account validation rules in real-time via Tooling API
- 🔄 **Stage Changes** — Toggle rules on/off locally before committing
- 🚀 **Deploy** — Push all staged changes to Salesforce in one click
- ⚡ **Bulk Actions** — Activate All / Deactivate All with a single button
- 🔒 **Secure by Design** — Session stored in `httpOnly` cookie (XSS-safe, never in `localStorage`)
- 📡 **Health Endpoint** — `GET` + `HEAD /health` for UptimeRobot monitoring

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 18 + Vite |
| Styling | Vanilla CSS (light theme, Salesforce blue palette) |
| Icons | Lucide React |
| Backend | Node.js + Express |
| Auth | OAuth 2.0 with PKCE + JWT in `httpOnly` cookie |
| Salesforce API | Tooling API (validation rules) |
| Frontend Deploy | Vercel |
| Backend Deploy | Render |

---

## Architecture

```
┌─────────────────┐        ┌──────────────────┐        ┌─────────────────┐
│                 │        │                  │        │                 │
│  React (Vercel) │◄──────►│ Express (Render) │◄──────►│   Salesforce    │
│                 │  HTTP  │                  │  REST  │   Tooling API   │
│  - Login page   │ Cookie │  - OAuth proxy   │        │                 │
│  - Dashboard    │        │  - API routes    │        │  Validation     │
│  - Stage/Deploy │        │  - JWT session   │        │  Rules (Acct)   │
└─────────────────┘        └──────────────────┘        └─────────────────┘
```

### OAuth Flow
```
User clicks Login
  → Backend redirects to Salesforce (with PKCE code_challenge)
  → User logs in + approves access
  → Salesforce sends code to /oauth/callback
  → Backend exchanges code for access_token (with code_verifier)
  → Backend creates JWT, stores in httpOnly cookie
  → Redirects cleanly to /dashboard
```

---

## Application Flow

### Full OAuth + API Sequence

```mermaid
sequenceDiagram
    participant User
    participant WebApp
    participant Backend
    participant Salesforce

    User->>WebApp: Click "Login with Salesforce"
    WebApp->>Backend: GET /auth/login
    Backend->>Salesforce: Redirect to OAuth Authorize URL (+ PKCE challenge)
    Salesforce->>User: Show login + permission screen
    User->>Salesforce: Enter credentials & Approve
    Salesforce->>Backend: GET /oauth/callback?code=xxx&state=yyy
    Backend->>Salesforce: POST /token (exchange code + PKCE verifier)
    Salesforce->>Backend: access_token + instance_url
    Backend->>Salesforce: GET /id (fetch user profile)
    Salesforce->>Backend: display_name, email, org_id
    Backend->>WebApp: Set httpOnly cookie + Redirect to /dashboard
    WebApp->>Backend: GET /api/me (cookie sent automatically)
    Backend->>WebApp: User info JSON
    WebApp->>Backend: GET /api/validation-rules (cookie sent automatically)
    Backend->>Salesforce: Tooling API query (ValidationRule WHERE Account)
    Salesforce->>Backend: Rules list with Active status
    Backend->>WebApp: Rules JSON
    WebApp->>User: Display rules table with toggle switches
```

### Stage → Deploy Flow

```mermaid
sequenceDiagram
    participant User
    participant WebApp
    participant Backend
    participant Salesforce

    User->>WebApp: Toggle a rule OFF
    WebApp->>WebApp: Stage change locally (amber badge shown)
    Note over WebApp: Salesforce NOT updated yet
    Note over WebApp: Deploy button shows "Deploy (1)"

    User->>WebApp: Toggle more rules / Click "Activate All"
    WebApp->>WebApp: Stage all changes locally
    Note over WebApp: Deploy button shows "Deploy (N)"

    User->>WebApp: Click "Deploy (N)"
    WebApp->>Backend: POST /api/validation-rules/deploy { changes: [...] }
    loop For each staged change
        Backend->>Salesforce: GET ValidationRule metadata
        Salesforce->>Backend: Full metadata object
        Backend->>Salesforce: PATCH ValidationRule (active: true/false)
        Salesforce->>Backend: 204 No Content
    end
    Backend->>WebApp: { success: true, results: [...] }
    WebApp->>Backend: GET /api/validation-rules (refresh)
    Backend->>Salesforce: Tooling API query
    Salesforce->>Backend: Updated rules list
    Backend->>WebApp: Fresh rules JSON
    WebApp->>User: Updated table (green/gray badges, no pending)
```


## Project Structure

```
ASE Assignment/
├── assets/
│   ├── login.png                        # Login page screenshot
│   └── dashboard.png                  # Dashboard screenshot
├── backend/
│   ├── server.js          # Express server — OAuth, API routes
│   ├── package.json
│   ├── .env               # ⚠️ Never commit (gitignored)
│   └── .gitignore
├── frontend/
│   ├── src/
│   │   ├── App.jsx                      # Router
│   │   ├── main.jsx                     # React entry
│   │   ├── index.css                    # Global styles
│   │   └── components/
│   │       ├── LoginPage.jsx            # Salesforce login UI
│   │       └── Dashboard.jsx            # Validation rules manager
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js                   # Dev proxy → backend:3000
│   ├── vercel.json                      # SPA routing for Vercel
│   └── .env                            # VITE_API_URL (empty in dev)
│   └── .gitignore
├── render.yaml                          # Render deployment config
├── README.md
└── LICENSE.md
```

---

## Local Setup

### Prerequisites
- Node.js 18+
- A [Salesforce Developer Org](https://developer.salesforce.com/signup)
- A Salesforce **External Client App** with OAuth configured

### 1. Clone the repo
```bash
git clone https://github.com/your-username/sf-validation-manager.git
cd sf-validation-manager
```

### 2. Install dependencies
```powershell
# Backend
cd backend
npm install

# Frontend
cd ..\frontend
npm install
```

### 3. Configure environment variables

Copy and fill in `backend/.env`:
```env
SF_CLIENT_ID=your_consumer_key
SF_CLIENT_SECRET=your_consumer_secret
SF_CALLBACK_URL=http://localhost:3000/oauth/callback
SF_LOGIN_URL=https://login.salesforce.com
FRONTEND_URL=http://localhost:5173
JWT_SECRET=your_long_random_secret
PORT=3000
```

> Generate a strong JWT secret:
> ```powershell
> node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
> ```

### 4. Run locally (two terminals)

**Terminal 1 — Backend:**
```powershell
cd backend
npm start
```

**Terminal 2 — Frontend:**
```powershell
cd frontend
npm run dev
```

Open **http://localhost:5173**

---

## Salesforce Setup

### 1. Create Validation Rules
Go to: **Setup → Object Manager → Account → Validation Rules → New**

Create 4–5 rules. Examples:

| Rule Name | Formula | Error Message |
|---|---|---|
| `Phone_Required` | `ISBLANK(Phone)` | Account phone number is required. |
| `Website_Must_Have_HTTP` | `NOT(BEGINS(Website, "http"))` | Website must start with http or https. |
| `Annual_Revenue_Positive` | `AnnualRevenue < 0` | Annual Revenue cannot be negative. |
| `Industry_Required` | `ISPICKVAL(Industry, "")` | Industry field is required. |
| `Billing_City_Required` | `ISBLANK(BillingCity)` | Billing City is required. |

> **Note:** Use `ISPICKVAL(Field, "")` for picklist fields — `ISBLANK()` doesn't work on them.

### 2. Create External Client App
**Setup → External Client Apps → External Client App Manager → New External Client App**

| Setting | Value |
|---|---|
| OAuth Flow | Enable Authorization Code and Credentials Flow |
| Callback URL (dev) | `http://localhost:3000/oauth/callback` |
| Callback URL (prod) | `https://your-app.onrender.com/oauth/callback` |
| Scopes | `api`, `refresh_token`, `openid`, `id` |
| PKCE | Enabled (Require PKCE extension) |

---

## API Endpoints

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/health` | Public | Service health check (JSON) |
| `HEAD` | `/health` | Public | UptimeRobot ping |
| `GET` | `/auth/login` | Public | Redirect to Salesforce OAuth |
| `GET` | `/oauth/callback` | Public | Handle OAuth code exchange |
| `POST` | `/auth/logout` | Cookie | Clear session cookie |
| `GET` | `/api/me` | Cookie | Get logged-in user info |
| `GET` | `/api/validation-rules` | Cookie | Fetch all Account validation rules |
| `PATCH` | `/api/validation-rules/:id/toggle` | Cookie | Toggle a single rule |
| `POST` | `/api/validation-rules/toggle-all` | Cookie | Toggle all rules |
| `POST` | `/api/validation-rules/deploy` | Cookie | Deploy staged changes to Salesforce |

---

## Deployment

### Step-by-step order

```
1. Push code to GitHub
2. Deploy backend → Render
      Note the URL: https://xxxx.onrender.com
3. Add Render URL to Salesforce External Client App callback URLs
4. Set env vars in Render dashboard (see below)
5. Set VITE_API_URL in frontend/.env
6. Deploy frontend → Vercel
      Note the URL: https://xxxx.vercel.app
7. Set FRONTEND_URL=https://xxxx.vercel.app in Render env vars
8. Redeploy backend on Render
```

### Render Environment Variables (set in dashboard)

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` |
| `SF_CLIENT_ID` | Your Consumer Key |
| `SF_CLIENT_SECRET` | Your Consumer Secret |
| `SF_CALLBACK_URL` | `https://your-app.onrender.com/oauth/callback` |
| `SF_LOGIN_URL` | `https://login.salesforce.com` |
| `FRONTEND_URL` | `https://your-app.vercel.app` |
| `JWT_SECRET` | Strong random string (32+ chars) |

### Frontend `.env` for production
```env
VITE_API_URL=https://your-app.onrender.com
```

### UptimeRobot (keep Render alive)
- **Monitor Type:** HTTP(s)
- **URL:** `https://your-app.onrender.com/health`
- **Method:** HEAD
- **Interval:** Every 5 minutes

---

## Security

| Mechanism | Implementation |
|---|---|
| OAuth 2.0 + PKCE | Prevents authorization code interception |
| `httpOnly` cookie | JWT never accessible to JavaScript (XSS-safe) |
| `secure` cookie flag | HTTPS-only in production |
| `SameSite=none` | Required for cross-origin (Vercel + Render) |
| CORS whitelist | Only frontend origin allowed |
| `.env` gitignored | Credentials never committed |

---

## Reference

- Sample app: [sfswitch.herokuapp.com](https://sfswitch.herokuapp.com/)
- Salesforce Tooling API Docs: [developer.salesforce.com](https://developer.salesforce.com/docs/atlas.en-us.api_tooling.meta/api_tooling/)

---

## License

MIT License - See [LICENSE](./LICENSE.md) file for details
