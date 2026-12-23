const express = require("express");
const path = require("path");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const cookieParser = require("cookie-parser");
const { Pool } = require("pg");

const app = express();
const port = process.env.PORT || 3000;
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_URL ? { rejectUnauthorized: false } : false });
const required = ["DATABASE_URL", "ADMIN_EMAIL", "ADMIN_PASSWORD", "SESSION_SECRET"];
const missing = required.filter(k => !process.env[k]);
app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname)));

async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS members (
      id BIGSERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), last_seen_at TIMESTAMPTZ
    );
    ALTER TABLE members ALTER COLUMN email DROP NOT NULL;
    ALTER TABLE members ADD COLUMN IF NOT EXISTS phone TEXT;
    CREATE UNIQUE INDEX IF NOT EXISTS members_phone_unique ON members(phone) WHERE phone IS NOT NULL;
    CREATE TABLE IF NOT EXISTS predictions (
      id BIGSERIAL PRIMARY KEY, sport TEXT NOT NULL, league TEXT, fixture TEXT NOT NULL,
      selection TEXT NOT NULL, odds TEXT, category TEXT NOT NULL DEFAULT 'free',
      analysis TEXT, status TEXT NOT NULL DEFAULT 'pending', result TEXT NOT NULL DEFAULT 'pending',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS winning_tickets (
      id BIGSERIAL PRIMARY KEY, member_email TEXT NOT NULL, image_url TEXT NOT NULL,
      note TEXT, status TEXT NOT NULL DEFAULT 'pending', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS announcements (
      id BIGSERIAL PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL,
      published BOOLEAN NOT NULL DEFAULT FALSE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}
function requireConfig(req, res, next) {
  if (missing.length) return res.status(503).json({ error: "Server setup incomplete", missing });
  next();
}
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: true, legacyHeaders: false });
function requireAdmin(req, res, next) {
  const auth = String(req.headers.authorization || "");
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : req.cookies.sbf_admin;
  if (!token) return res.status(401).json({ error: "Please sign in" });
  try {
    const payload = jwt.verify(token, process.env.SESSION_SECRET);
    if (payload.email !== String(process.env.ADMIN_EMAIL || "").trim().toLowerCase()) throw new Error("Invalid admin");
    req.admin = payload;
    next();
  } catch { return res.status(401).json({ error: "Session expired. Please sign in again." }); }
}
app.get("/healthz", (req, res) => res.json({ ok: true, configured: missing.length === 0 }));
const goalApiCache = new Map();
app.get("/api/scores/live", async (req, res) => {
  if (!process.env.GOAL_API_KEY) return res.status(503).json({ error: "Football data API key is not configured yet." });
  try {
    const cached = goalApiCache.get("live");
    if (cached && Date.now() - cached.savedAt < 60 * 1000) return res.json({ ...cached.payload, cached: true });
    const upstream = await fetch("https://api.goal-api.com/v1/fixtures/live", {
      headers: { Authorization: "Bearer " + process.env.GOAL_API_KEY, Accept: "application/json" },
      signal: AbortSignal.timeout(15000)
    });
    const payload = await upstream.json();
    if (!upstream.ok || payload.success === false) {
      console.error("GOAL API live request failed", upstream.status, payload.error || payload.message || "unknown");
      return res.status(503).json({ error: upstream.status === 401 ? "GOAL API rejected the key. Check the Render environment variable." : "Live football data is temporarily unavailable." });
    }
    const result = { success: true, data: Array.isArray(payload.data) ? payload.data : [], cached: false };
    goalApiCache.set("live", { savedAt: Date.now(), payload: result });
    res.json(result);
  } catch (err) {
    console.error("GOAL API live connection failed", err.message);
    res.status(503).json({ error: "Could not reach the live football data provider." });
  }
});


app.get("/api/scores/match/:id", async (req, res) => {
  if (!process.env.GOAL_API_KEY) return res.status(503).json({ error: "Football data API key is not configured." });
  const id = String(req.params.id || "");
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) return res.status(400).json({ error: "Invalid match ID." });
  const key = "match:" + id;
  const cached = goalApiCache.get(key);
  if (cached && Date.now() - cached.savedAt < 45 * 1000) return res.json({ ...cached.payload, cached: true });
  const headers = { Authorization: "Bearer " + process.env.GOAL_API_KEY, Accept: "application/json" };
  const paths = ["", "/events", "/lineups", "/statistics", "/cards", "/substitutions"];
  try {
    const responses = await Promise.all(paths.map(async suffix => {
      const upstream = await fetch("https://api.goal-api.com/v1/fixtures/" + encodeURIComponent(id) + suffix, { headers, signal: AbortSignal.timeout(15000) });
      const body = await upstream.json().catch(() => ({}));
      if (!upstream.ok || body.success === false) return { ok: false, status: upstream.status, data: null };
      return { ok: true, data: body.data ?? body };
    }));
    if (!responses[0].ok) return res.status(404).json({ error: "Match details are not available from the provider." });
    const result = { success: true, data: { fixture: responses[0].data, events: responses[1].data, lineups: responses[2].data, statistics: responses[3].data, cards: responses[4].data, substitutions: responses[5].data }, unavailable: paths.slice(1).filter((p,i)=>!responses[i+1].ok) };
    goalApiCache.set(key, { savedAt: Date.now(), payload: result });
    res.json(result);
  } catch (err) {
    console.error("GOAL API match details failed", err.message);
    res.status(503).json({ error: "Could not load match details right now." });
  }
});

app.get("/api/scores/fixtures", async (req, res) => {
  if (!process.env.GOAL_API_KEY) return res.status(503).json({ error: "Football data API key is not configured yet." });
  const date = String(req.query.date || new Date().toISOString().slice(0,10));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: "Date must be YYYY-MM-DD." });
  const cached = goalApiCache.get(date);
  if (cached && Date.now() - cached.savedAt < 15 * 60 * 1000) return res.json({ ...cached.payload, cached: true });
  try {
    const upstream = await fetch("https://api.goal-api.com/v1/fixtures/date/" + encodeURIComponent(date), {
      headers: { Authorization: "Bearer " + process.env.GOAL_API_KEY, Accept: "application/json" },
      signal: AbortSignal.timeout(15000)
    });
    const payload = await upstream.json();
    if (!upstream.ok || payload.success === false) {
      console.error("GOAL API request failed", upstream.status, payload.error || payload.message || "unknown");
      return res.status(upstream.status === 401 ? 502 : 503).json({ error: upstream.status === 401 ? "Football data API rejected the key. Check the GOAL_API_KEY setting." : "Football data is temporarily unavailable." });
    }
    const result = { success: true, data: Array.isArray(payload.data) ? payload.data : [], cached: false };
    goalApiCache.set(date, { savedAt: Date.now(), payload: result });
    res.json(result);
  } catch (err) {
    console.error("GOAL API connection failed", err.message);
    res.status(503).json({ error: "Could not reach the football data provider. Please try again later." });
  }
});

app.post("/api/admin/login", requireConfig, loginLimiter, async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const expected = Buffer.from(process.env.ADMIN_PASSWORD || "");
  const supplied = Buffer.from(password);
  const passwordOk = expected.length > 0 && supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
  if (email !== process.env.ADMIN_EMAIL.toLowerCase() || !passwordOk) {
    return res.status(401).json({ error: "Invalid email or password" });
  }
  const token = jwt.sign({ email }, process.env.SESSION_SECRET, { expiresIn: "8h" });
  res.cookie("sbf_admin", token, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 8 * 60 * 60 * 1000 });
  res.json({ ok: true, email, token });
});
app.post("/api/admin/logout", (req, res) => { res.clearCookie("sbf_admin", { httpOnly: true, secure: true, sameSite: "lax", path: "/" }); res.json({ ok: true }); });
app.get("/api/admin/me", requireConfig, requireAdmin, (req, res) => res.json({ email: req.admin.email }));
app.get("/api/admin/member-stats", requireConfig, requireAdmin, async (req, res) => {
  const { rows } = await pool.query("SELECT COUNT(*)::int AS total_users, COUNT(*) FILTER (WHERE last_seen_at >= NOW() - INTERVAL '5 minutes')::int AS active_users FROM members");
  res.json(rows[0]);
});
app.get("/api/admin/members", requireConfig, requireAdmin, async (req, res) => {
  const { rows } = await pool.query("SELECT id,email,created_at,last_seen_at FROM members ORDER BY created_at DESC LIMIT 500");
  res.json(rows);
});
function normalizePhone(value) { return String(value || "").replace(/[\\s()-]/g, ""); }
function requireMember(req, res, next) {
  const auth = String(req.headers.authorization || "");
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token) return res.status(401).json({ error: "Please sign in to your member account." });
  try {
    const payload = jwt.verify(token, process.env.SESSION_SECRET);
    if (payload.role !== "member" || !payload.memberId) throw new Error("Invalid member");
    req.member = payload;
    next();
  } catch { return res.status(401).json({ error: "Your session has expired. Please sign in again." }); }
}
app.post("/api/members/register", requireConfig, loginLimiter, async (req, res) => {
  const emailInput = String(req.body.email || "").trim().toLowerCase();
  const phone = normalizePhone(req.body.phone);
  const email = emailInput || null;
  const password = String(req.body.password || "");
  if ((!email && !phone) || (email && !/^\\S+@\\S+\\.\\S+$/.test(email)) || (phone && !/^\\+?[0-9]{8,15}$/.test(phone)) || password.length < 8) {
    return res.status(400).json({ error: "Enter a valid email or phone number and a password of at least 8 characters." });
  }
  try {
    const hash = await require("bcryptjs").hash(password, 12);
    await pool.query("INSERT INTO members(email,phone,password_hash) VALUES($1,$2,$3)", [email, phone || null, hash]);
    res.status(201).json({ ok: true, message: "Account created. You can now sign in." });
  } catch (err) {
    if (err.code === "23505") return res.status(409).json({ error: "That email or phone number is already registered." });
    console.error("Member registration failed", err); res.status(500).json({ error: "Could not create account." });
  }
});
app.post("/api/members/login", requireConfig, loginLimiter, async (req, res) => {
  const identifier = String(req.body.identifier || "").trim();
  const normalizedEmail = identifier.toLowerCase();
  const normalizedPhone = normalizePhone(identifier);
  const { rows } = await pool.query(
    "SELECT id,email,phone,password_hash FROM members WHERE (email IS NOT NULL AND LOWER(email)=$1) OR (phone IS NOT NULL AND phone=$2) LIMIT 1",
    [normalizedEmail, normalizedPhone]
  );
  const member = rows[0];
  const valid = member && await require("bcryptjs").compare(String(req.body.password || ""), member.password_hash);
  if (!valid) return res.status(401).json({ error: "Incorrect email/phone number or password." });
  await pool.query("UPDATE members SET last_seen_at=NOW() WHERE id=$1", [member.id]);
  const token = jwt.sign({ memberId: member.id, role: "member", email: member.email || null }, process.env.SESSION_SECRET, { expiresIn: "30d" });
  res.json({ ok: true, token, member: { id: member.id, email: member.email, phone: member.phone } });
});
app.post("/api/members/activity", requireConfig, requireMember, async (req, res) => {
  await pool.query("UPDATE members SET last_seen_at=NOW() WHERE id=$1", [req.member.memberId]);
  res.json({ ok: true });
});
app.get("/api/members/me", requireConfig, requireMember, async (req, res) => {
  const { rows } = await pool.query("SELECT id,email,phone,created_at FROM members WHERE id=$1", [req.member.memberId]);
  if (!rows[0]) return res.status(404).json({ error: "Member account not found." });
  res.json(rows[0]);
});
app.get("/api/admin/predictions", requireConfig, requireAdmin, async (req, res) => {
  const { rows } = await pool.query("SELECT * FROM predictions ORDER BY created_at DESC");
  res.json(rows);
});
app.post("/api/admin/predictions", requireConfig, requireAdmin, async (req, res) => {
  const { sport, league, fixture, selection, odds, category, analysis } = req.body;
  if (!sport || !fixture || !selection) return res.status(400).json({ error: "Sport, fixture and selection are required" });
  const { rows } = await pool.query(
    "INSERT INTO predictions(sport,league,fixture,selection,odds,category,analysis) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *",
    [sport, league || null, fixture, selection, odds || null, category === "vip" ? "vip" : "free", analysis || null]);
  res.status(201).json(rows[0]);
});
app.patch("/api/admin/predictions/:id", requireConfig, requireAdmin, async (req, res) => {
  const { status, result } = req.body;
  const { rows } = await pool.query("UPDATE predictions SET status=COALESCE($1,status), result=COALESCE($2,result), updated_at=NOW() WHERE id=$3 RETURNING *", [status || null, result || null, req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: "Prediction not found" });
  res.json(rows[0]);
});
app.delete("/api/admin/predictions/:id", requireConfig, requireAdmin, async (req, res) => {
  await pool.query("DELETE FROM predictions WHERE id=$1", [req.params.id]); res.json({ ok: true });
});
app.get("/api/admin/tickets", requireConfig, requireAdmin, async (req, res) => {
  const { rows } = await pool.query("SELECT * FROM winning_tickets ORDER BY created_at DESC"); res.json(rows);
});
app.patch("/api/admin/tickets/:id", requireConfig, requireAdmin, async (req, res) => {
  const status = ["approved","rejected","pending"].includes(req.body.status) ? req.body.status : null;
  if (!status) return res.status(400).json({ error: "Invalid status" });
  const { rows } = await pool.query("UPDATE winning_tickets SET status=$1 WHERE id=$2 RETURNING *", [status, req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: "Ticket not found" });
  res.json(rows[0]);
});
app.get("/api/admin/announcements", requireConfig, requireAdmin, async (req, res) => {
  const { rows } = await pool.query("SELECT * FROM announcements ORDER BY created_at DESC"); res.json(rows);
});
app.post("/api/admin/announcements", requireConfig, requireAdmin, async (req, res) => {
  const { title, body, published } = req.body;
  if (!title || !body) return res.status(400).json({ error: "Title and body are required" });
  const { rows } = await pool.query("INSERT INTO announcements(title,body,published) VALUES($1,$2,$3) RETURNING *", [title,body,!!published]); res.status(201).json(rows[0]);
});
app.get("/admin", (req, res) => res.sendFile(path.join(__dirname, "admin.html")));
app.get("*", (req, res) => res.sendFile(path.join(__dirname, "index.html")));
app.listen(port, async () => {
  try { if (process.env.DATABASE_URL) await initDb(); console.log("Sam Betting Family server listening on " + port); }
  catch (err) { console.error("Database initialization failed", err); process.exit(1); }
});
