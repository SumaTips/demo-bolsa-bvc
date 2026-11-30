import http from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const cacheFile = path.join(root, 'data', 'quotes.json');
const apiRoot = (process.env.BVC_API_URL || 'https://www.bolsadecaracas.com/api/').replace(/\/?$/, '/');
const port = Number(process.env.PORT || 3000);
let cached = null;

const send = (res, status, body, type = 'application/json; charset=utf-8') => {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': 'http://localhost:'+port, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' });
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
};
const caracasDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Caracas', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const dateKey = value => {
  if (!value) return caracasDate();
  const s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  return dmy ? `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}` : caracasDate();
};
const updatedToday = value => value && new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Caracas', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value)) === caracasDate();
const pick = (obj, names) => {
  if (!obj || typeof obj !== 'object') return undefined;
  const wanted = new Set(names.map(n => n.toLowerCase()));
  for (const [k, v] of Object.entries(obj)) if (wanted.has(k.toLowerCase())) return v;
  for (const v of Object.values(obj)) { const found = pick(v, names); if (found !== undefined) return found; }
};
const findArray = (obj, requiredKeys) => {
  if (Array.isArray(obj) && obj.some(x => x && typeof x === 'object' && requiredKeys.some(k => Object.keys(x).some(kk => kk.toLowerCase() === k.toLowerCase())))) return obj;
  if (obj && typeof obj === 'object') for (const v of Object.values(obj)) { const found = findArray(v, requiredKeys); if (found) return found; }
  return null;
};
const num = value => {
  if (typeof value === 'number') return value;
  if (value == null || value === '') return null;
  const s = String(value).trim().replace(/\s/g, '');
  const normalized = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
};
async function apiGet(route, token) {
  const response = await fetch(new URL(route.replace(/^\//, ''), apiRoot), { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
  const text = await response.text();
  let data; try { data = JSON.parse(text); } catch { throw new Error(`La BVC respondió HTTP ${response.status} con un formato no JSON en ${route}.`); }
  if (!response.ok) throw new Error(`La BVC respondió HTTP ${response.status} en ${route}.`);
  if (data?.Success === false || data?.success === false) throw new Error(`La API BVC reportó un error en ${route}.`);
  return data;
}
async function refreshQuotes() {
  const email = process.env.BVC_API_EMAIL, password = process.env.BVC_API_PASSWORD;
  if (!email || !password) throw new Error('Faltan BVC_API_EMAIL y BVC_API_PASSWORD en el archivo .env local.');
  const loginRes = await fetch(new URL('login', apiRoot), { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ sEmail: email, sPassword: password }) });
  let login; try { login = await loginRes.json(); } catch { throw new Error('La respuesta de inicio de sesión de la BVC no fue JSON.'); }
  if (!loginRes.ok || login?.Success === false || login?.success === false) throw new Error(`No se pudo iniciar sesión en la API BVC (HTTP ${loginRes.status}).`);
  const token = pick(login, ['token', 'access_token', 'accessToken', 'bearer']);
  if (typeof token !== 'string' || !token) throw new Error('La respuesta de login no contiene un token reconocido; hay que ajustar el adaptador al formato de la BVC.');

  const [summary, indices] = await Promise.all([
    apiGet('mercado/renta-variable/titulos', token),
    apiGet('mercado/indices', token)
  ]);
  const rows = findArray(summary, ['COD_SIMB', 'PRECIO', 'PRECIO_ULT']);
  if (!rows?.length) throw new Error('La API respondió, pero no se encontró la lista de cotizaciones en el resumen de renta variable.');
  const stocks = rows.map(r => ({
    symbol: String(pick(r, ['COD_SIMB', 'symbol', 'ticker']) || '').trim().toUpperCase(),
    name: String(pick(r, ['DESC_EMP', 'DESC_SIMB', 'name']) || '').trim(),
    sector: String(pick(r, ['SECTOR', 'DESC_SECTOR']) || 'Sin clasificar').trim(),
    price: num(pick(r, ['PRECIO', 'PRECIO_ULT', 'PRECIO_CIE', 'ULTIMO_PRECIO'])),
    change: num(pick(r, ['ULT_VAR_REL', 'VAR_REL', 'VARIACION_RELATIVA']))
  })).filter(x => x.symbol && x.price !== null && x.price > 0);
  if (!stocks.length) throw new Error('La respuesta de la BVC no contiene símbolos con precios válidos.');
  const ibc = num(pick(indices, ['INDI_ACTUAL']));
  const result = { asOf: dateKey(pick(summary, ['fe_fecha_resumen', 'fecha'])), updatedAt: new Date().toISOString(), source: 'BVC API', ibc, stocks };
  cached = result;
  await mkdir(path.dirname(cacheFile), { recursive: true });
  await writeFile(cacheFile, JSON.stringify(result, null, 2), 'utf8');
  return result;
}
async function loadCache() {
  if (cached) return cached;
  try { cached = JSON.parse(await readFile(cacheFile, 'utf8')); } catch { cached = null; }
  return cached;
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204, {});
  const url = new URL(req.url, `http://localhost:${port}`);
  if (req.method === 'GET' && url.pathname === '/api/quotes') {
    const old = await loadCache();
    if (updatedToday(old?.updatedAt)) return send(res, 200, old);
    try { return send(res, 200, await refreshQuotes()); }
    catch (e) { return send(res, 503, { error: e.message, cached: old }); }
  }
  if (req.method === 'POST' && url.pathname === '/api/refresh') {
    try { return send(res, 200, await refreshQuotes()); }
    catch (e) { return send(res, 502, { error: e.message }); }
  }
  if (req.method === 'GET' && url.pathname === '/') {
    try { return send(res, 200, await readFile(path.join(root, 'index.html'), 'utf8'), 'text/html; charset=utf-8'); }
    catch { return send(res, 404, 'No se encontró index.html', 'text/plain; charset=utf-8'); }
  }
  return send(res, 404, { error: 'Ruta no encontrada.' });
});
server.listen(port, '127.0.0.1', () => console.log(`Demo BVC disponible en http://localhost:${port}`));
