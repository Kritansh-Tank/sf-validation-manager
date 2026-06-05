require('dotenv').config();
const express = require('express');
const cors = require('cors');
const axios = require('axios');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');

const app = express();
const PORT = process.env.PORT || 3000;
const isProd = process.env.NODE_ENV === 'production';

// ─── Config ───────────────────────────────────────────────────────────────────
const SF_CLIENT_ID    = process.env.SF_CLIENT_ID;
const SF_CLIENT_SECRET = process.env.SF_CLIENT_SECRET;
const SF_CALLBACK_URL  = process.env.SF_CALLBACK_URL || 'http://localhost:3000/oauth/callback';
const SF_LOGIN_URL     = process.env.SF_LOGIN_URL    || 'https://login.salesforce.com';
const FRONTEND_URL     = process.env.FRONTEND_URL    || 'http://localhost:5173';
const JWT_SECRET       = process.env.JWT_SECRET      || 'dev_secret_change_in_prod';

// ─── Cookie config ────────────────────────────────────────────────────────────
// httpOnly = JS cannot read it (XSS safe)
// secure   = HTTPS only in production
// sameSite = 'none' required for cross-origin (Render + Vercel)
const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: isProd,
  sameSite: isProd ? 'none' : 'lax',
  maxAge: 8 * 60 * 60 * 1000, // 8 hours
};

// ─── PKCE Helpers ─────────────────────────────────────────────────────────────
const pkceStore = new Map();

function generateCodeVerifier() {
  return crypto.randomBytes(32).toString('base64url');
}
function generateCodeChallenge(verifier) {
  return crypto.createHash('sha256').update(verifier).digest('base64url');
}
function generateState() {
  return crypto.randomBytes(16).toString('hex');
}

// ─── Middleware ───────────────────────────────────────────────────────────────
app.use(cors({
  origin: FRONTEND_URL,
  credentials: true,           // Required for cookies to be sent cross-origin
  methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD'],
  allowedHeaders: ['Content-Type'],
}));

app.use(express.json());
app.use(cookieParser());

// ─── Auth Middleware ──────────────────────────────────────────────────────────
// Reads JWT from httpOnly cookie — JS on the frontend NEVER touches this token
function requireAuth(req, res, next) {
  const token = req.cookies.sf_token;
  if (!token) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  try {
    req.sfAuth = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.clearCookie('sf_token', COOKIE_OPTIONS);
    return res.status(401).json({ error: 'Session expired. Please log in again.' });
  }
}

// ─── Health Check (GET + HEAD for UptimeRobot / uptime monitors) ──────────────
app.route('/health')
  .get((req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'sf-validation-manager-backend',
      timestamp: new Date().toISOString(),
      uptime: Math.floor(process.uptime()) + 's',
    });
  })
  .head((req, res) => {
    // HEAD must not include a body — status 200 + headers only
    res.status(200).end();
  });

// ─── Auth: Redirect to Salesforce login ───────────────────────────────────────
app.get('/auth/login', (req, res) => {
  const state         = generateState();
  const codeVerifier  = generateCodeVerifier();
  const codeChallenge = generateCodeChallenge(codeVerifier);

  pkceStore.set(state, { codeVerifier, createdAt: Date.now() });
  setTimeout(() => pkceStore.delete(state), 10 * 60 * 1000); // auto-expire in 10 min

  const params = new URLSearchParams({
    response_type:         'code',
    client_id:             SF_CLIENT_ID,
    redirect_uri:          SF_CALLBACK_URL,
    scope:                 'api refresh_token openid id',
    state,
    code_challenge:        codeChallenge,
    code_challenge_method: 'S256',
  });

  res.redirect(`${SF_LOGIN_URL}/services/oauth2/authorize?${params}`);
});

// ─── Auth: OAuth Callback from Salesforce ─────────────────────────────────────
app.get('/oauth/callback', async (req, res) => {
  const { code, state, error } = req.query;

  if (error) {
    return res.redirect(`${FRONTEND_URL}?error=${encodeURIComponent(error)}`);
  }
  if (!state || !pkceStore.has(state)) {
    return res.redirect(`${FRONTEND_URL}?error=invalid_state`);
  }

  const { codeVerifier } = pkceStore.get(state);
  pkceStore.delete(state);

  try {
    // Exchange authorization code for access token
    const tokenRes = await axios.post(
      `${SF_LOGIN_URL}/services/oauth2/token`,
      new URLSearchParams({
        grant_type:    'authorization_code',
        client_id:     SF_CLIENT_ID,
        client_secret: SF_CLIENT_SECRET,
        redirect_uri:  SF_CALLBACK_URL,
        code,
        code_verifier: codeVerifier,
      }),
      { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
    );

    const { access_token, instance_url, id: idUrl } = tokenRes.data;

    // Fetch user profile
    const userInfoRes = await axios.get(idUrl, {
      headers: { Authorization: `Bearer ${access_token}` },
    });

    const userInfo = {
      name:     userInfoRes.data.display_name || userInfoRes.data.username,
      email:    userInfoRes.data.email || '',
      username: userInfoRes.data.username,
      orgId:    userInfoRes.data.organization_id,
      userId:   userInfoRes.data.user_id,
    };

    // Sign a JWT containing SF credentials
    const appToken = jwt.sign(
      { accessToken: access_token, instanceUrl: instance_url, userInfo },
      JWT_SECRET,
      { expiresIn: '8h' }
    );

    // ✅ Store in httpOnly cookie — frontend JS can NEVER read this
    res.cookie('sf_token', appToken, COOKIE_OPTIONS);

    // Redirect cleanly — no token in URL
    res.redirect(`${FRONTEND_URL}/dashboard`);

  } catch (err) {
    console.error('OAuth callback error:', err.response?.data || err.message);
    res.redirect(`${FRONTEND_URL}?error=auth_failed`);
  }
});

// ─── Auth: Logout ─────────────────────────────────────────────────────────────
app.post('/auth/logout', (req, res) => {
  res.clearCookie('sf_token', COOKIE_OPTIONS);
  res.json({ success: true });
});

// ─── Auth check (used by frontend on load) ────────────────────────────────────
app.get('/api/me', requireAuth, (req, res) => {
  res.json(req.sfAuth.userInfo);
});

// ─── GET all Account validation rules ────────────────────────────────────────
app.get('/api/validation-rules', requireAuth, async (req, res) => {
  const { accessToken, instanceUrl } = req.sfAuth;
  try {
    const query = `SELECT Id, ValidationName, Active, Description, ErrorMessage, ErrorDisplayField FROM ValidationRule WHERE EntityDefinition.QualifiedApiName = 'Account'`;
    const response = await axios.get(
      `${instanceUrl}/services/data/v59.0/tooling/query`,
      { params: { q: query }, headers: { Authorization: `Bearer ${accessToken}` } }
    );
    res.json(response.data.records || []);
  } catch (err) {
    console.error('Fetch rules error:', err.response?.data || err.message);
    res.status(500).json({ error: 'Failed to fetch validation rules', details: err.response?.data });
  }
});

// ─── PATCH toggle a single rule ───────────────────────────────────────────────
app.patch('/api/validation-rules/:id/toggle', requireAuth, async (req, res) => {
  const { id } = req.params;
  const { active } = req.body;
  const { accessToken, instanceUrl } = req.sfAuth;

  try {
    const ruleRes = await axios.get(
      `${instanceUrl}/services/data/v59.0/tooling/sobjects/ValidationRule/${id}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );

    await axios.patch(
      `${instanceUrl}/services/data/v59.0/tooling/sobjects/ValidationRule/${id}`,
      { Metadata: { ...ruleRes.data.Metadata, active } },
      { headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' } }
    );

    res.json({ success: true, id, active });
  } catch (err) {
    console.error('Toggle rule error:', err.response?.data || err.message);
    res.status(500).json({ error: 'Failed to toggle rule', details: err.response?.data });
  }
});

// ─── POST toggle ALL rules ────────────────────────────────────────────────────
app.post('/api/validation-rules/toggle-all', requireAuth, async (req, res) => {
  const { active } = req.body;
  const { accessToken, instanceUrl } = req.sfAuth;

  try {
    const query = `SELECT Id FROM ValidationRule WHERE EntityDefinition.QualifiedApiName = 'Account'`;
    const rulesRes = await axios.get(
      `${instanceUrl}/services/data/v59.0/tooling/query`,
      { params: { q: query }, headers: { Authorization: `Bearer ${accessToken}` } }
    );

    const results = [];
    for (const rule of rulesRes.data.records || []) {
      try {
        const detail = await axios.get(
          `${instanceUrl}/services/data/v59.0/tooling/sobjects/ValidationRule/${rule.Id}`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        await axios.patch(
          `${instanceUrl}/services/data/v59.0/tooling/sobjects/ValidationRule/${rule.Id}`,
          { Metadata: { ...detail.data.Metadata, active } },
          { headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' } }
        );
        results.push({ id: rule.Id, success: true });
      } catch (e) {
        results.push({ id: rule.Id, success: false, error: e.response?.data });
      }
    }

    res.json({ success: true, active, results });
  } catch (err) {
    console.error('Toggle all error:', err.response?.data || err.message);
    res.status(500).json({ error: 'Failed to toggle all rules', details: err.response?.data });
  }
});

// ─── POST deploy staged changes ──────────────────────────────────────────────
// Accepts: { changes: [{ id, active }] }
// Pushes all staged changes to Salesforce at once
app.post('/api/validation-rules/deploy', requireAuth, async (req, res) => {
  const { changes } = req.body;
  const { accessToken, instanceUrl } = req.sfAuth;

  if (!changes || changes.length === 0) {
    return res.status(400).json({ error: 'No changes provided' });
  }

  const results = [];
  for (const change of changes) {
    try {
      // Fetch full rule metadata (required for PATCH)
      const detail = await axios.get(
        `${instanceUrl}/services/data/v59.0/tooling/sobjects/ValidationRule/${change.id}`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      // Apply the staged active state
      await axios.patch(
        `${instanceUrl}/services/data/v59.0/tooling/sobjects/ValidationRule/${change.id}`,
        { Metadata: { ...detail.data.Metadata, active: change.active } },
        { headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' } }
      );
      results.push({ id: change.id, success: true });
    } catch (e) {
      console.error(`Deploy failed for ${change.id}:`, e.response?.data || e.message);
      results.push({ id: change.id, success: false, error: e.response?.data });
    }
  }

  const allSuccess = results.every(r => r.success);
  res.json({ success: allSuccess, results });
});


app.listen(PORT, () => {
  console.log(`🚀 Backend running on port ${PORT}`);
  console.log(`   Mode: ${isProd ? 'production' : 'development'}`);
  console.log(`   Callback: ${SF_CALLBACK_URL}`);
  console.log(`   Frontend: ${FRONTEND_URL}`);
});
