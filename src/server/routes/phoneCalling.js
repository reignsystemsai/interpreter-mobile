const express = require("express");
const { createClient } = require("@supabase/supabase-js");

const { requireUser } = require("../supabase");
const { validExpoPushToken } = require("../push");

const router = express.Router();
const APPS = new Set(["helux"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

router.use((req, res, next) => {
  const appId = req.get("X-Phone-App-Id");
  if (!APPS.has(appId) || req.query.appId !== appId ||
      (req.body?.appId !== undefined && req.body.appId !== appId)) {
    return res.status(400).json({ error: "Invalid phone app." });
  }
  req.phoneAppId = appId;
  return next();
}, requireUser);

router.put("/push-devices", async (req, res) => {
  const { deviceId, platform, provider, token } = req.body ?? {};
  if (typeof deviceId !== "string" || !UUID.test(deviceId) ||
      !["android", "ios"].includes(platform) || typeof token !== "string" ||
      !(provider === "expo" && validExpoPushToken(token) ||
        provider === "fcm" && platform === "android" && /^[A-Za-z0-9_:-]{20,4096}$/.test(token))) {
    return res.status(400).json({ error: "Invalid call notification registration." });
  }

  // Use the authenticated user's token so the RPC authorizes device ownership.
  const userClient = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY.trim(), {
    accessToken: async () => req.get("authorization").slice("Bearer ".length).trim(),
  });
  const { error } = await userClient.rpc("phone_register_push_device", {
    p_app_id: req.phoneAppId,
    p_device_id: deviceId,
    p_platform: platform,
    p_provider: provider,
    p_token: token,
  });

  if (error?.code === "42501") return res.status(403).json({ error: "Device access denied." });
  if (error) {
    console.warn("[Phone] Push registration failed", { appId: req.phoneAppId, code: error.code });
    return res.status(503).json({ error: "Call notifications are unavailable." });
  }
  return res.status(204).end();
});

module.exports = router;
