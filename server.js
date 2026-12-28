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
const allowedOrigins = new Set([
  "https://sam-betting-family.onrender.com",
  "https://www.sam-betting-family.com"
]);
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && (allowedOrigins.has(origin) || /^https?:\/\/localhost(:\d+)?$/.test(origin))) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
  }
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});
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
const sportmonksCache = new Map();
async function sportmonksGet(endpoint, cacheKey, ttlMs = 60000) {
  const cached = sportmonksCache.get(cacheKey);
  if (cached && Date.now() - cached.savedAt < ttlMs) return cached.payload;
  if (!process.env.SPORTMONKS_API_TOKEN) throw Object.assign(new Error("Sportmonks API token is not configured."), { status: 503 });
  const base = endpoint.startsWith("my/") ? "https://api.sportmonks.com/v3/" : "https://api.sportmonks.com/v3/football/";
  const url = new URL(base + endpoint);
  url.searchParams.set("api_token", process.env.SPORTMONKS_API_TOKEN);
  const response = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(20000) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.message === "Unauthenticated." || body.error) {
    console.error("Sportmonks request failed", endpoint, response.status, body.message || body.error || "unknown");
    throw Object.assign(new Error(response.status === 401 || response.status === 403 ? "Sportmonks rejected the API token or this plan does not include the requested data." : "Sportmonks data is temporarily unavailable."), { status: response.status === 404 ? 404 : 503 });
  }
  sportmonksCache.set(cacheKey, { savedAt: Date.now(), payload: body });
  return body;
}
app.get("/api/scores/provider-test", async (req, res) => {
  try {
    const startDate = new Date().toISOString().slice(0, 10);
    const end = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const endDate = end.toISOString().slice(0, 10);
    const [leagues, live, fixtures] = await Promise.all([
      sportmonksGet("my/leagues?include=country&per_page=100", "sm:test:leagues:country", 5 * 60 * 1000),
      sportmonksGet("livescores/inplay?include=participants;scores;state&per_page=5", "sm:test:live", 30 * 1000),
      sportmonksGet("fixtures/between/" + startDate + "/" + endDate + "?include=participants;league;state;scores&per_page=50", "sm:test:fixtures:" + startDate + ":" + endDate, 2 * 60 * 1000)
    ]);
    res.json({ ok: true, provider: "Sportmonks", testDateRange: { startDate, endDate }, leaguesReturned: Array.isArray(leagues.data) ? leagues.data.length : 0, liveFixturesReturned: Array.isArray(live.data) ? live.data.length : 0, upcomingFixturesReturned: Array.isArray(fixtures.data) ? fixtures.data.length : 0, leagueSample: (leagues.data || []).slice(0, 12).map(x => ({ id: x.id, name: x.name })), fixtureSample: (fixtures.data || []).slice(0, 10).map(x => ({ id: x.id, name: x.name, starting_at: x.starting_at, state_id: x.state_id, league: x.league?.name, participants: (x.participants || []).map(p => p.name) })), liveSample: (live.data || []).slice(0, 3).map(x => ({ id: x.id, name: x.name, state_id: x.state_id })) });
  } catch (err) {
    res.status(err.status || 503).json({ ok: false, provider: "Sportmonks", error: err.message });
  }
});
function sportmonksFixtureToClient(f) {
  const participants = Array.isArray(f.participants) ? f.participants : [];
  const home = participants.find(p => String(p.meta?.location || "").toLowerCase() === "home") || participants[0] || {};
  const away = participants.find(p => String(p.meta?.location || "").toLowerCase() === "away") || participants[1] || {};
  const scoreRows = Array.isArray(f.scores) ? f.scores : [];
  const scoreFor = location => {
    const row = scoreRows.find(x => String(x.description || "").toUpperCase() === "CURRENT" &&
      String(x.score?.participant || "").toLowerCase() === location);
    return row?.score?.goals ?? "";
  };
  const stateName = f.state?.name || f.state?.developer_name || "Scheduled";
  const liveNames = ["INPLAY", "1ST HALF", "2ND HALF", "HALF TIME", "EXTRA TIME", "PENALTY"];
  const status = liveNames.some(x => String(stateName).toUpperCase().includes(x)) ? "LIVE" : stateName;
  return {
    id: f.id,
    fixtureId: f.id,
    leagueName: f.league?.name || "Football",
    league: f.league?.name || "Football",
    homeTeamName: home.name || "Home",
    awayTeamName: away.name || "Away",
    homeTeamLogo: home.image_path || "",
    awayTeamLogo: away.image_path || "",
    homeTeamScore: scoreFor("home"),
    awayTeamScore: scoreFor("away"),
    matchStatus: status,
    status,
    kickoffUtc: f.starting_at || "",
    matchTime: f.starting_at || "",
    startingAt: f.starting_at || "",
    sportmonks: f
  };
}
app.get("/api/scores/live", async (req, res) => {
  try {
    const payload = await sportmonksGet("livescores/inplay?include=participants;scores;state;league.country&per_page=100", "sm:live", 20 * 1000);
    const data = Array.isArray(payload.data) ? payload.data.map(sportmonksFixtureToClient) : [];
    res.json({ success: true, data, provider: "Sportmonks", cached: false });
  } catch (err) {
    console.error("Sportmonks live request failed", err.message);
    res.status(err.status || 503).json({ error: err.message || "Live football data is temporarily unavailable." });
  }
});

// Football league browser endpoints. Provider responses are passed through without inventing data.
async function goalApiGet(pathname, cacheKey, ttlMs) {
  const cached = goalApiCache.get(cacheKey);
  if (cached && Date.now() - cached.savedAt < ttlMs) return { ...cached.payload, cached: true };
  if (!process.env.GOAL_API_KEY) throw Object.assign(new Error("Football data API key is not configured."), { status: 503 });
  const upstream = await fetch("https://api.goal-api.com/v1" + pathname, {
    headers: { Authorization: "Bearer " + process.env.GOAL_API_KEY, Accept: "application/json" },
    signal: AbortSignal.timeout(15000)
  });
  const body = await upstream.json().catch(() => ({}));
  if (!upstream.ok || body.success === false) {
    console.error("GOAL API league request failed", pathname, upstream.status, body.error || body.message || "unknown");
    throw Object.assign(new Error(upstream.status === 401 ? "Football data provider rejected the API key." : "League data is temporarily unavailable."), { status: upstream.status === 404 ? 404 : 503 });
  }
  const payload = { success: true, data: body.data ?? body, pagination: body.pagination || null, cached: false };
  goalApiCache.set(cacheKey, { savedAt: Date.now(), payload });
  return payload;
}
app.get("/api/scores/countries", async (req, res) => {
  try { res.json(await goalApiGet("/countries", "countries", 60 * 60 * 1000)); }
  catch (err) { res.status(err.status || 503).json({ error: err.message || "Could not load countries." }); }
});
app.get("/api/scores/leagues", async (req, res) => {
  try {
    const payload = await sportmonksGet("my/leagues?include=country&per_page=100", "sm:my:leagues:country", 60 * 60 * 1000);
    const data = (Array.isArray(payload.data) ? payload.data : []).map(l => ({
      id: l.id, name: l.name, countryName: l.country?.name || "International",
      country: l.country?.name || "International", image_path: l.image_path || ""
    }));
    res.json({ success: true, data, provider: "Sportmonks", cached: false });
  } catch (err) {
    console.error("Sportmonks leagues request failed", err.message);
    res.status(err.status || 503).json({ error: err.message || "Could not load available leagues." });
  }
});
app.get("/api/scores/league/:id/:section", async (req, res) => {
  const id = String(req.params.id || "");
  const section = String(req.params.section || "");
  if (!/^\d{1,12}$/.test(id) || !["fixtures","standings","results"].includes(section)) {
    return res.status(400).json({ error: "Invalid league request." });
  }
  try {
    if (section === "standings") {
      const payload = await sportmonksGet("standings?include=participant;details;form&filters=standingLeagues:" + id + "&per_page=50", "sm:standings:" + id, 15 * 60 * 1000);
      const data = (payload.data || []).map(row => ({ ...row, teamName: row.participant?.name || "Team", played: row.details?.find(x => /played/i.test(x.type?.name || ""))?.value ?? "", won: "", drawn: "", lost: "" }));
      return res.json({ success: true, data, provider: "Sportmonks" });
    }
    const from = section === "results" ? new Date(Date.now() - 30 * 86400000) : new Date();
    const to = section === "results" ? new Date() : new Date(Date.now() + 30 * 86400000);
    const fmt = d => d.toISOString().slice(0, 10);
    const payload = await sportmonksGet("fixtures/between/" + fmt(from) + "/" + fmt(to) + "?include=participants;league;state;scores&filters=fixtureLeagues:" + id + "&per_page=50", "sm:league:" + id + ":" + section, 5 * 60 * 1000);
    const data = (payload.data || []).map(sportmonksFixtureToClient);
    return res.json({ success: true, data, provider: "Sportmonks" });
  } catch (err) {
    console.error("Sportmonks league section failed", id, section, err.message);
    res.status(err.status || 503).json({ error: err.message || "Could not load league data." });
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
  const names = ["fixture","events","lineups","statistics","cards","substitutions","commentary"];
  try {
    const responses = await Promise.all(names.map(async name => {
      const suffix = name === "fixture" ? "" : "/" + name;
      const upstream = await fetch("https://api.goal-api.com/v1/fixtures/" + encodeURIComponent(id) + suffix, { headers, signal: AbortSignal.timeout(15000) });
      const body = await upstream.json().catch(() => ({}));
      if (!upstream.ok || body.success === false) return { ok: false, status: upstream.status, data: null };
      return { ok: true, data: body.data ?? body };
    }));
    if (!responses[0].ok) return res.status(404).json({ error: "Match details are not available from the provider." });
    const result = { success: true, data: Object.fromEntries(names.map((name,i)=>[name,responses[i].data])), unavailable: names.filter((name,i)=>i>0&&!responses[i].ok) };
    goalApiCache.set(key, { savedAt: Date.now(), payload: result });
    res.json(result);
  } catch (err) {
    console.error("GOAL API match details failed", err.message);
    res.status(503).json({ error: "Could not load match details right now." });
  }
});

app.get("/api/scores/fixtures", async (req, res) => {
  const date = String(req.query.date || new Date().toISOString().slice(0, 10));
  if (!/^\d{4}-\\d{2}-\\d{2}$/.test(date)) return res.status(400).json({ error: "Date must be YYYY-MM-DD." });
  try {
    const payload = await sportmonksGet("fixtures/date/" + date + "?include=participants;league.country;state;scores&per_page=100", "sm:fixtures:" + date, 2 * 60 * 1000);
    const data = Array.isArray(payload.data) ? payload.data.map(sportmonksFixtureToClient) : [];
    res.json({ success: true, data, provider: "Sportmonks", cached: false });
  } catch (err) {
    console.error("Sportmonks fixtures request failed", date, err.message);
    res.status(err.status || 503).json({ error: err.message || "Football fixtures are temporarily unavailable." });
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
