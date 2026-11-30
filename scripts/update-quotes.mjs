import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outFile = path.join(root, 'data', 'quotes.json');
const apiRoot = (process.env.BVC_API_URL || 'https://www.bolsadecaracas.com/api/').replace(/\/?$/, '/');
const caracasDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Caracas', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const dateKey = value => {
  if (!value) return caracasDate();
  const s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  return dmy ? `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}` : caracasDate();
};
const pick = (obj, names) => {
  if (!obj || typeof obj !== 'object') return undefined;
  const wanted = new Set(names.map(x => x.toLowerCase()));
  for (const [k, v] of Object.entries(obj)) if (wanted.has(k.toLowerCase())) return v;
  for (const v of Object.values(obj)) { const found = pick(v, names); if (found !== undefined) return found; }
};
const findArray = (obj, keys) => {
  if (Array.isArray(obj) && obj.some(x => x && typeof x === 'object' && keys.some(k => Object.keys(x).some(key => key.toLowerCase() === k.toLowerCase())))) return obj;
  if (obj && typeof obj === 'object') for (const v of Object.values(obj)) { const found = findArray(v, keys); if (found) return found; }
  return null;
};
const num = v => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (v == null || v === '') return null;
  const s = String(v).trim().replace(/\s/g, '');
  const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s);
  return Number.isFinite(n) ? n : null;
};
async function get(route, token) {
  const r = await fetch(new URL(route, apiRoot), { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
  const data = await r.json();
  if (!r.ok || data?.Success === false || data?.success === false) throw new Error(`BVC API request failed: ${route} (${r.status})`);
  return data;
}

try {
  const { BVC_API_EMAIL: email, BVC_API_PASSWORD: password } = process.env;
  if (!email || !password) throw new Error('Missing BVC_API_EMAIL or BVC_API_PASSWORD Actions secrets.');
  const loginResponse = await fetch(new URL('login', apiRoot), {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ sEmail: email, sPassword: password })
  });
  const login = await loginResponse.json();
  if (!loginResponse.ok || login?.Success === false || login?.success === false) throw new Error(`BVC login failed (${loginResponse.status}).`);
  const token = pick(login, ['token', 'access_token', 'accessToken', 'bearer']);
  if (typeof token !== 'string' || !token) throw new Error('No recognized token in BVC login response.');

  const [summary, indices] = await Promise.all([
    get('mercado/renta-variable/titulos', token),
    get('mercado/indices', token)
  ]);
  const rawRows = findArray(summary, ['COD_SIMB', 'PRECIO', 'PRECIO_ULT']);
  if (!rawRows?.length) throw new Error('No quote rows found in BVC variable-income response.');
  const stocks = rawRows.map(r => ({
    symbol: String(pick(r, ['COD_SIMB', 'symbol', 'ticker']) || '').trim().toUpperCase(),
    name: String(pick(r, ['DESC_EMP', 'DESC_SIMB', 'name']) || '').trim(),
    sector: String(pick(r, ['SECTOR', 'DESC_SECTOR']) || 'Sin clasificar').trim(),
    price: num(pick(r, ['PRECIO', 'PRECIO_ULT', 'PRECIO_CIE', 'ULTIMO_PRECIO'])),
    change: num(pick(r, ['ULT_VAR_REL', 'VAR_REL', 'VARIACION_RELATIVA']))
  })).filter(s => s.symbol && s.name && s.price !== null && s.price > 0);
  if (!stocks.length) throw new Error('BVC response contains no valid priced equities.');
  const payload = {
    source: 'BVC API',
    asOf: dateKey(pick(summary, ['fe_fecha_resumen', 'fecha'])),
    updatedAt: new Date().toISOString(),
    ibc: num(pick(indices, ['INDI_ACTUAL'])),
    stocks
  };
  await mkdir(path.dirname(outFile), { recursive: true });
  await writeFile(outFile, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  console.log(`Updated ${stocks.length} BVC symbols for session ${payload.asOf}.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
