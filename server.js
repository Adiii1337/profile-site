// server.js — robust IP + admin + geo
import 'dotenv/config';
import express from 'express';
import session from 'express-session';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Make sure ./db exists
const dbDir = path.join(__dirname, 'db');
if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });

const app = express();

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'change-this';
const SESSION_SECRET = process.env.SESSION_SECRET || 'dev-secret';
const TRUST_PROXY = (process.env.TRUST_PROXY || 'true').toLowerCase() === 'true';

// important when behind Cloudflare/Render/Vercel/nginx
if (TRUST_PROXY) app.set('trust proxy', true);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false }));

app.use(
  session({
    name: 'sess',
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: false // set true when enforcing HTTPS
    }
  })
);

// ---------- IP helpers ----------
function normalizeIPv6(ip = '') {
  // handle "::ffff:1.2.3.4" -> "1.2.3.4"
  if (ip.startsWith('::ffff:')) return ip.slice(7);
  return ip;
}

function isPrivateIP(ip = '') {
  if (!ip) return true;
  ip = normalizeIPv6(ip);

  // IPv4 private ranges
  if (/^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(ip)) return true;

  // IPv6 loopback/link-local/ULA
  if (ip === '::1') return true;
  if (ip.startsWith('fe80:')) return true; // link-local
  if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // unique local

  return false;
}

function isLikelyPublicIP(ip = '') {
  return !isPrivateIP(ip);
}

function getClientIPFromHeaders(req) {
  // Cloudflare first
  const cf = req.headers['cf-connecting-ip'];
  if (cf) return normalizeIPv6(cf);

  // Standard list (may be a chain "ip, ip, ip")
  const xff = req.headers['x-forwarded-for'];
  if (xff) return normalizeIPv6(xff.split(',')[0].trim());

  // Nginx / misc
  const xr = req.headers['x-real-ip'];
  if (xr) return normalizeIPv6(xr);

  // Express-provided
  if (req.ip) return normalizeIPv6(req.ip);
  if (req.socket?.remoteAddress) return normalizeIPv6(req.socket.remoteAddress);

  return '';
}

// ---------- DB ----------
const db = await open({
  filename: path.join(__dirname, 'db', 'messages.db'),
  driver: sqlite3.Database
});

await db.exec(`
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    text TEXT NOT NULL,
    ip TEXT,
    ua TEXT,
    city TEXT,
    region TEXT,
    country TEXT,
    lat REAL,
    lon REAL,
    timezone TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

// ---------- Static ----------
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html')) {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    }
  }
}));

// ---------- Public API ----------
app.post('/api/message', async (req, res) => {
  try {
    const text = (req.body?.text || '').toString().trim();
    // client fallback IP (only used if server IP is private)
    const clientReportedIp = normalizeIPv6((req.body?.clientIp || '').toString().trim());

    if (!text || text.length < 2 || text.length > 2000) {
      return res.status(400).json({ ok: false, error: 'Invalid message' });
    }

    // Derive IP
    let ip = getClientIPFromHeaders(req);
    if (isPrivateIP(ip) && isLikelyPublicIP(clientReportedIp)) {
      ip = clientReportedIp; // fallback to client public IP when local dev
    }

    const ua = req.headers['user-agent'] || '';

    // Geo only if public IP
    let city = null, region = null, country = null, lat = null, lon = null, timezone = null;
    if (isLikelyPublicIP(ip)) {
      try {
        const r = await fetch(`https://ipapi.co/${ip}/json/`, { headers: { 'User-Agent': 'profile-card/1.0' } });
        if (r.ok) {
          const j = await r.json();
          city = j.city || null;
          region = j.region || null;
          country = j.country_name || j.country || null;
          lat = j.latitude ?? null;
          lon = j.longitude ?? null;
          timezone = j.timezone || null;
        }
      } catch {
        // ignore
      }
    }

    const stmt = await db.run(
      `INSERT INTO messages (text, ip, ua, city, region, country, lat, lon, timezone)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [text, ip, ua, city, region, country, lat, lon, timezone]
    );

    res.json({ ok: true, id: stmt.lastID });
  } catch (e) {
    console.error(e);
    res.status(500).json({ ok: false, error: 'Server error' });
  }
});

// ---------- Admin auth ----------
function requireAuth(req, res, next) {
  if (req.session?.authed === true) return next();
  res.status(401).json({ ok: false, error: 'Unauthorized' });
}

app.post('/admin/login', (req, res) => {
  const { password } = req.body || {};
  if (password && password === ADMIN_PASSWORD) {
    req.session.authed = true;
    return res.json({ ok: true });
  }
  res.status(401).json({ ok: false, error: 'Invalid password' });
});

app.post('/admin/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

// ---------- Admin APIs ----------
app.get('/admin/api/messages', requireAuth, async (req, res) => {
  const rows = await db.all(
    `SELECT id, text, ip, city, region, country, lat, lon, timezone, created_at
     FROM messages ORDER BY id DESC LIMIT 1000`
  );
  res.json({ ok: true, data: rows });
});

app.get('/admin/api/messages/:id', requireAuth, async (req, res) => {
  const row = await db.get(
    `SELECT id, text, ip, ua, city, region, country, lat, lon, timezone, created_at
     FROM messages WHERE id = ?`,
    [req.params.id]
  );
  if (!row) return res.status(404).json({ ok: false, error: 'Not found' });
  res.json({ ok: true, data: row });
});

app.get('/admin/api/export.csv', requireAuth, async (req, res) => {
  const rows = await db.all(
    `SELECT id, created_at, text, ip, city, region, country, lat, lon, timezone, ua
     FROM messages ORDER BY id DESC`
  );
  const header = 'id,created_at,text,ip,city,region,country,lat,lon,timezone,ua';
  const lines = rows.map(r => [
    r.id,
    `"${r.created_at}"`,
    `"${(r.text || '').replaceAll('"', '""')}"`,
    `"${r.ip || ''}"`,
    `"${r.city || ''}"`,
    `"${r.region || ''}"`,
    `"${r.country || ''}"`,
    r.lat ?? '',
    r.lon ?? '',
    `"${r.timezone || ''}"`,
    `"${(r.ua || '').replaceAll('"', '""')}"`
  ].join(','));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="messages.csv"');
  res.send([header, ...lines].join('\n'));
});

// Convenience routes
app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});
app.get('/docs', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'docs.html'));
});

// Debug endpoint to check what IPs the server sees
app.get('/admin/api/_debug-ip', (req, res) => {
  res.json({
    derived: getClientIPFromHeaders(req),
    x_forwarded_for: req.headers['x-forwarded-for'] || null,
    cf_connecting_ip: req.headers['cf-connecting-ip'] || null,
    x_real_ip: req.headers['x-real-ip'] || null,
    req_ip: req.ip || null
  });
});

app.listen(PORT, () => {
  console.log(`Server running: http://localhost:${PORT}`);
});
