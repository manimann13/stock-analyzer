// Zero-dependency local server: serves /public and runs /api/* handlers like Vercel does.
// Usage: npm start   (then open http://localhost:3000)
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import chart from './api/chart.js';
import quotes from './api/quotes.js';
import search from './api/search.js';
import profile from './api/profile.js';
import options from './api/options.js';
import research from './api/research.js';
import screener from './api/screener.js';
import macro from './api/macro.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const routes = { '/api/chart': chart, '/api/quotes': quotes, '/api/search': search, '/api/profile': profile, '/api/options': options, '/api/research': research, '/api/screener': screener, '/api/macro': macro };
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const PORT = Number(process.env.PORT) || 3000;
const SECURITY = JSON.parse(await readFile(new URL('./vercel.json', import.meta.url), 'utf8')).headers[0].headers;

http.createServer(async (req, res) => {
  for (const h of SECURITY) if (h.key !== 'Strict-Transport-Security') res.setHeader(h.key, h.value.replace('; upgrade-insecure-requests', ''));
  const url = new URL(req.url, 'http://localhost');
  const handler = routes[url.pathname];
  if (handler) {
    req.query = Object.fromEntries(url.searchParams);
    res.status = (code) => { res.statusCode = code; return res; };
    res.json = (obj) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(obj)); };
    try { await handler(req, res); } catch (e) { res.statusCode = 500; res.end(String(e)); }
    return;
  }
  const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
  const file = path.join(root, rel);
  if (file !== root && !file.startsWith(root + path.sep)) { res.statusCode = 403; return res.end(); }
  try {
    const body = await readFile(file);
    res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.end(body);
  } catch {
    res.statusCode = 404; res.end('Not found');
  }
}).listen(PORT, () => console.log(`Stock analyzer running at http://localhost:${PORT}`));
