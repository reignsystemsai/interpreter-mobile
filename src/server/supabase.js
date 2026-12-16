const { createClient } = require("@supabase/supabase-js");

let adminClient;

function translatorSignerFetch(projectUrl, secretKey) {
  const signerEndpoint = new URL("/rest/v1/rpc/issue_translator_livekit_token", projectUrl);

  return (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.origin !== signerEndpoint.origin || url.pathname !== signerEndpoint.pathname) return fetch(input, init);

    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    // The Data API authenticates modern secret keys through apikey, not a JWT.
    if (headers.get("authorization") === `Bearer ${secretKey}`) headers.delete("authorization");
    return fetch(input, { ...init, headers });
  };
}

function isSupabaseConfigured() {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY);
}

function getSupabaseAdmin() {
  if (!isSupabaseConfigured()) return null;
  if (!adminClient) {
    const projectUrl = process.env.SUPABASE_URL;
    const secretKey = process.env.SUPABASE_SECRET_KEY.trim();
    adminClient = createClient(
      projectUrl,
      secretKey,
      {
        auth: { autoRefreshToken: false, persistSession: false },
        ...(secretKey.startsWith("sb_secret_") ? { global: { fetch: translatorSignerFetch(projectUrl, secretKey) } } : {})
      }
    );
  }
  return adminClient;
}

async function requireUser(req, res, next) {
  const admin = getSupabaseAdmin();
  if (!admin) {
    return res.status(503).json({ error: "Account services are not configured" });
  }

  const authorization = req.get("authorization") || "";
  const token = authorization.startsWith("Bearer ")
    ? authorization.slice("Bearer ".length).trim()
    : "";
  if (!token) return res.status(401).json({ error: "Authentication required" });

  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) {
    return res.status(401).json({ error: "Invalid or expired session" });
  }

  req.interpreterUser = data.user;
  return next();
}

module.exports = { getSupabaseAdmin, isSupabaseConfigured, requireUser };
