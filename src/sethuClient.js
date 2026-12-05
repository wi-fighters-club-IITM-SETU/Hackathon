const zlib = require('node:zlib');
const config = require('./config');

// Rate-limit-friendly TTL caches & in-flight request deduplication
const cache = {
  health: { ts: 0, data: null },
  dids: { ts: 0, data: null, promise: null },
  issuedCreds: { ts: 0, data: null, promise: null },
  schemas: new Map(),     // schemaId -> { ts, data, promise }
  statusLists: new Map()  // listUrl  -> { ts, data, promise }
};

function invalidateCredentialCaches() {
  cache.issuedCreds.ts = 0;
  cache.issuedCreds.data = null;
  cache.statusLists.clear();
}

function invalidateDidCache() {
  cache.dids.ts = 0;
  cache.dids.data = null;
}

async function sethuRequest(method, apiPath, { body, auth = true } = {}) {
  const url = apiPath.startsWith('http') ? apiPath : `${config.SETHU_API_URL}${apiPath}`;
  const headers = {};
  if (auth && config.SETHU_API_KEY) headers.Authorization = `Bearer ${config.SETHU_API_KEY}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.SETHU_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal
    });
    const text = await res.text();
    const ms = Math.max(1, Date.now() - startedAt);
    let data = null;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = text;
    }
    return { ok: res.ok, status: res.status, ms, data, text };
  } finally {
    clearTimeout(timer);
  }
}

async function getCachedHealth() {
  const now = Date.now();
  if (cache.health.data && now - cache.health.ts < 60_000) return cache.health.data;
  try {
    const r = await sethuRequest('GET', '/health', { auth: false });
    const result = r.ok && typeof r.data === 'object' ? { ...r.data, chain: r.data.chain || 'ok' } : { status: 'down' };
    cache.health = { ts: now, data: result };
    return result;
  } catch {
    return { status: 'down', chain: 'unreachable' };
  }
}

async function getCachedDids(force = false) {
  const now = Date.now();
  if (!force && cache.dids.data && now - cache.dids.ts < 60_000) {
    return { ok: true, status: 200, ms: 1, data: cache.dids.data };
  }
  if (!cache.dids.promise) {
    cache.dids.promise = sethuRequest('GET', '/v1/dids')
      .then((r) => {
        if (r.ok && r.data?.dids) cache.dids = { ts: Date.now(), data: r.data, promise: null };
        else cache.dids.promise = null;
        return r;
      })
      .catch((err) => {
        cache.dids.promise = null;
        throw err;
      });
  }
  return cache.dids.promise;
}

async function getCachedIssuedCredentials(force = false) {
  const now = Date.now();
  if (!force && cache.issuedCreds.data && now - cache.issuedCreds.ts < 30_000) {
    return { ok: true, status: 200, ms: 1, data: cache.issuedCreds.data };
  }
  if (!cache.issuedCreds.promise) {
    cache.issuedCreds.promise = sethuRequest('GET', '/v1/credentials?role=issued')
      .then((r) => {
        if (r.ok && r.data?.credentials) cache.issuedCreds = { ts: Date.now(), data: r.data, promise: null };
        else cache.issuedCreds.promise = null;
        return r;
      })
      .catch((err) => {
        cache.issuedCreds.promise = null;
        throw err;
      });
  }
  return cache.issuedCreds.promise;
}

async function getCachedSchemaDocument(schemaId) {
  const now = Date.now();
  const entry = cache.schemas.get(schemaId);
  if (entry?.data && now - entry.ts < 600_000) return entry.data;
  if (entry?.promise) return entry.promise;

  const promise = sethuRequest('GET', `/schemas/${encodeURIComponent(schemaId)}`, { auth: false })
    .then((r) => {
      if (r.ok && r.data && typeof r.data === 'object') {
        cache.schemas.set(schemaId, { ts: Date.now(), data: r.data, promise: null });
        return r.data;
      }
      cache.schemas.delete(schemaId);
      return null;
    })
    .catch(() => {
      cache.schemas.delete(schemaId);
      return null;
    });

  cache.schemas.set(schemaId, { ts: 0, data: null, promise });
  return promise;
}

function parseB64urlJson(segment) {
  return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
}

function decodeJwtPayload(jwt) {
  const parts = String(jwt || '').split('.');
  if (parts.length < 2) return null;
  try {
    return parseB64urlJson(parts[1]);
  } catch {
    return null;
  }
}

function decodeSdJwtClaims(sdJwt) {
  const parts = String(sdJwt || '').split('~');
  const header = (() => {
    try { return parseB64urlJson(parts[0].split('.')[0]); } catch { return {}; }
  })();
  const payload = decodeJwtPayload(parts[0]) || {};
  const claims = {};
  const subject = payload.credentialSubject || payload.vc?.credentialSubject || {};
  for (const [k, v] of Object.entries(subject)) {
    if (k !== 'id' && !k.startsWith('_')) claims[k] = v;
  }
  for (const seg of parts.slice(1)) {
    if (!seg) continue;
    try {
      const arr = parseB64urlJson(seg);
      if (Array.isArray(arr) && arr.length >= 3) claims[arr[1]] = arr[2];
    } catch { /* KB-JWT */ }
  }
  return { header, payload, claims };
}

function inflateBitstring(encodedList) {
  if (!encodedList) return null;
  const rawB64 = encodedList.startsWith('u') ? encodedList.slice(1) : encodedList;
  const buf = Buffer.from(rawB64, 'base64url');
  try {
    return zlib.gunzipSync(buf);
  } catch {
    const chunks = [];
    const inf = zlib.createInflateRaw();
    inf.on('data', (c) => chunks.push(c));
    inf.on('error', () => {});
    if (buf.length > 18) {
      inf.write(buf.subarray(10, -8));
      inf.flush(zlib.constants.Z_SYNC_FLUSH);
    }
    return Buffer.concat(chunks);
  }
}

function bitAt(bitstringBuf, index) {
  if (!bitstringBuf || index === undefined || index === null) return 0;
  const idx = Number(index);
  const byteIdx = idx >> 3;
  if (byteIdx < 0 || byteIdx >= bitstringBuf.length) return 0;
  return (bitstringBuf[byteIdx] >> (7 - (idx & 7))) & 1;
}

async function getStatusListInfo(listUrlOrId) {
  const url = listUrlOrId.startsWith('http')
    ? listUrlOrId
    : `${config.SETHU_API_URL}/status/${encodeURIComponent(listUrlOrId)}`;
  const now = Date.now();
  const entry = cache.statusLists.get(url);
  if (entry?.data && now - entry.ts < 30_000) return entry.data;
  if (entry?.promise) return entry.promise;

  const promise = sethuRequest('GET', url, { auth: false })
    .then((r) => {
      if (!r.ok) {
        cache.statusLists.delete(url);
        return { url, error: `HTTP ${r.status}`, bitstring: null, builtAt: null };
      }
      const token = typeof r.data === 'string' ? r.data : r.text;
      const payload = decodeJwtPayload(token) || {};
      const encodedList = payload.credentialSubject?.encodedList || payload.vc?.credentialSubject?.encodedList;
      const info = {
        url,
        bitstring: inflateBitstring(encodedList),
        builtAt: payload.validFrom || (payload.iat ? new Date(payload.iat * 1000).toISOString() : new Date().toISOString()),
        error: null
      };
      cache.statusLists.set(url, { ts: Date.now(), data: info, promise: null });
      return info;
    })
    .catch((err) => {
      cache.statusLists.delete(url);
      return { url, error: err.message, bitstring: null, builtAt: null };
    });

  cache.statusLists.set(url, { ts: 0, data: null, promise });
  return promise;
}

async function enrichCredentialStatuses(creds) {
  const uniqueListIds = new Set();
  for (const c of creds) {
    if (c.status?.revocation?.list_id) uniqueListIds.add(c.status.revocation.list_id);
    if (c.status?.suspension?.list_id) uniqueListIds.add(c.status.suspension.list_id);
  }
  const listResults = new Map();
  await Promise.all(
    Array.from(uniqueListIds).map(async (id) => {
      listResults.set(id, await getStatusListInfo(id));
    })
  );

  return creds.map((c) => {
    const revInfo = c.status?.revocation?.list_id ? listResults.get(c.status.revocation.list_id) : null;
    const suspInfo = c.status?.suspension?.list_id ? listResults.get(c.status.suspension.list_id) : null;
    const revoked = revInfo?.bitstring ? bitAt(revInfo.bitstring, c.status.revocation.index) === 1 : false;
    const suspended = suspInfo?.bitstring ? bitAt(suspInfo.bitstring, c.status.suspension.index) === 1 : false;
    const statusUnknown = Boolean((c.status?.revocation && revInfo?.error) || (c.status?.suspension && suspInfo?.error));
    return { ...c, revoked, suspended, statusUnknown };
  });
}

module.exports = {
  sethuRequest,
  getCachedHealth,
  getCachedDids,
  getCachedIssuedCredentials,
  getCachedSchemaDocument,
  invalidateCredentialCaches,
  invalidateDidCache,
  decodeSdJwtClaims,
  getStatusListInfo,
  bitAt,
  enrichCredentialStatuses
};
