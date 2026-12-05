const crypto = require('node:crypto');
const config = require('./config');
const sethu = require('./sethuClient');

const shares = new Map();

function sendJson(res, status, data, { sethuStatus, ms } = {}) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8' };
  if (sethuStatus !== undefined) headers['X-Sethu-Status'] = String(sethuStatus);
  if (ms !== undefined) headers['X-Sethu-Ms'] = String(ms);
  res.writeHead(status, headers);
  res.end(JSON.stringify(data));
}

function formatUpstreamError(r) {
  const msg = r.data?.error?.message || r.data?.message || r.data?.error || `Sethu API error (HTTP ${r.status})`;
  return { error: typeof msg === 'string' ? msg : JSON.stringify(msg), details: r.data };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 1024 * 1024) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function originOf(req) {
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  const host = req.headers.host || `${config.HOST}:${config.PORT}`;
  return `${proto}://${host}`;
}

function summarizeVerifyReport(report, fallbackSchemaId) {
  const sid = report.schema_id || fallbackSchemaId;
  const meta = config.SCHEMA_META[sid];
  const checks = report.checks || [];
  const sigPassed = Boolean(checks.find((c) => c.name === 'signature')?.passed);
  const revFailed = checks.some((c) => c.name === 'revocation_status' && !c.passed);
  const suspFailed = checks.some((c) => c.name === 'suspension_status' && !c.passed);
  const statusLabel = revFailed ? 'Revoked' : suspFailed ? 'Suspended' : 'Active';

  return {
    schema_id: sid,
    schema_name: meta?.name || sid,
    short_name: meta?.shortName || sid,
    weight: meta?.weight || 0,
    earned_weight: report.valid ? (meta?.weight || 0) : 0,
    signature_valid: sigPassed,
    status: statusLabel
  };
}

async function handleApi(req, res, pathname, query) {
  const origin = originOf(req);

  if (req.method === 'GET' && pathname === '/api/config') {
    const [health, schemaDocs] = await Promise.all([
      sethu.getCachedHealth(),
      Promise.all(config.SCHEMAS_CONFIG.map((s) => sethu.getCachedSchemaDocument(s.id)))
    ]);
    const schemas = config.SCHEMAS_CONFIG.map((s, idx) => ({
      ...s,
      schemaDoc: schemaDocs[idx] || null
    }));

    return sendJson(res, 200, {
      health,
      sethuApiUrl: config.SETHU_API_URL,
      defaultSchemaId: config.DEFAULT_SCHEMA_ID,
      defaultIssuerDid: config.DEFAULT_ISSUER_DID,
      defaultHolderDid: config.DEFAULT_HOLDER_DID,
      defaultAudience: config.DEFAULT_AUDIENCE_SBI,
      nonceTtlSeconds: config.NONCE_TTL_SECONDS,
      schemas
    });
  }

  if (req.method === 'GET' && pathname === '/api/dids') {
    const r = await sethu.getCachedDids(query.get('refresh') === '1');
    if (!r.ok) return sendJson(res, r.status, formatUpstreamError(r), { sethuStatus: r.status, ms: r.ms });
    return sendJson(res, 200, r.data, { sethuStatus: r.status, ms: r.ms });
  }

  if (req.method === 'POST' && pathname === '/api/dids') {
    const body = await readBody(req);
    const r = await sethu.sethuRequest('POST', '/v1/dids', { body });
    if (r.ok) sethu.invalidateDidCache();
    if (!r.ok) return sendJson(res, r.status, formatUpstreamError(r), { sethuStatus: r.status, ms: r.ms });
    return sendJson(res, r.status, r.data, { sethuStatus: r.status, ms: r.ms });
  }

  if (req.method === 'GET' && pathname === '/api/wallet') {
    const holder = query.get('holder') || '';
    const r = await sethu.getCachedIssuedCredentials(query.get('refresh') === '1');
    if (!r.ok) return sendJson(res, r.status, formatUpstreamError(r), { sethuStatus: r.status, ms: r.ms });

    const filtered = (r.data.credentials || [])
      .filter((c) => (!holder || c.holder_did === holder) && Boolean(config.SCHEMA_META[c.schema_id]))
      .sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
    const enriched = await sethu.enrichCredentialStatuses(filtered);
    const withWeight = enriched.map((c) => ({
      ...c,
      score_weight: config.SCHEMA_META[c.schema_id]?.weight || 0
    }));
    return sendJson(res, 200, { credentials: withWeight }, { sethuStatus: r.status, ms: r.ms });
  }

  if (req.method === 'GET' && (pathname === '/api/licences' || pathname === '/api/credentials')) {
    const [credRes, didRes] = await Promise.all([
      sethu.getCachedIssuedCredentials(query.get('refresh') === '1'),
      sethu.getCachedDids()
    ]);
    if (!credRes.ok) {
      return sendJson(res, credRes.status, formatUpstreamError(credRes), { sethuStatus: credRes.status, ms: credRes.ms });
    }
    const didMap = new Map((didRes.data?.dids || []).map((d) => [d.did, d]));
    const raw = (credRes.data.credentials || [])
      .filter((c) => Boolean(config.SCHEMA_META[c.schema_id]))
      .sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
    const enriched = await sethu.enrichCredentialStatuses(raw);

    const list = enriched.map((c) => {
      const meta = config.SCHEMA_META[c.schema_id];
      const { claims } = sethu.decodeSdJwtClaims(c.credential);
      const holder = didMap.get(c.holder_did);
      return {
        credential_id: c.credential_id,
        holder_did: c.holder_did,
        holder_label: holder?.label || claims[meta.nameKey] || 'Unknown Business',
        issuer_did: c.issuer_did,
        schema_id: c.schema_id,
        schema_name: meta.name,
        short_name: meta.shortName,
        score_weight: meta.weight,
        business_name: claims[meta.nameKey] || holder?.label || 'Unknown Business',
        identifier: claims[meta.idKey] || c.credential_id,
        revoked: c.revoked,
        suspended: c.suspended,
        statusUnknown: c.statusUnknown,
        created_at: c.created_at
      };
    });
    return sendJson(res, 200, { credentials: list, licences: list }, { sethuStatus: credRes.status, ms: credRes.ms });
  }

  if (req.method === 'POST' && pathname === '/api/issue') {
    const body = await readBody(req);
    const r = await sethu.sethuRequest('POST', '/v1/credentials', { body });
    if (r.ok) sethu.invalidateCredentialCaches();
    if (!r.ok) return sendJson(res, r.status, formatUpstreamError(r), { sethuStatus: r.status, ms: r.ms });
    const meta = config.SCHEMA_META[body.schema_id];
    return sendJson(res, r.status, {
      ...r.data,
      score_weight: meta?.weight || 0
    }, { sethuStatus: r.status, ms: r.ms });
  }

  if (req.method === 'POST' && pathname === '/api/present') {
    const body = await readBody(req);
    if (Array.isArray(body.items) && body.items.length) {
      const results = [];
      let totalMs = 0;
      for (const item of body.items) {
        const r = await sethu.sethuRequest('POST', '/v1/presentations', {
          body: {
            credential_id: item.credential_id,
            holder_did: item.holder_did || body.holder_did,
            disclose: item.disclose || [],
            nonce: body.nonce || '',
            audience: body.audience || ''
          }
        });
        totalMs += r.ms;
        if (!r.ok) return sendJson(res, r.status, formatUpstreamError(r), { sethuStatus: r.status, ms: totalMs });
        const meta = config.SCHEMA_META[item.schema_id];
        results.push({
          schema_id: item.schema_id,
          short_name: meta?.shortName || item.schema_id,
          weight: meta?.weight || 0,
          credential_id: item.credential_id,
          presentation: r.data.presentation
        });
      }
      const bundle = {
        type: 'StartSethuTrustBundle',
        holder_did: body.holder_did,
        audience: body.audience || '',
        nonce: body.nonce || '',
        presentations: results
      };
      const bundleStr = JSON.stringify(bundle);
      const shareId = crypto.randomBytes(4).toString('hex');
      shares.set(shareId, {
        presentation: bundleStr,
        audience: body.audience || '',
        nonce: body.nonce || '',
        createdAt: new Date().toISOString()
      });
      return sendJson(res, 200, {
        bundle,
        presentation: bundleStr,
        format: 'vc+sd-jwt-bundle',
        share_url: `${origin}/share/${shareId}`
      }, { sethuStatus: 200, ms: totalMs });
    }

    const r = await sethu.sethuRequest('POST', '/v1/presentations', { body });
    if (!r.ok) return sendJson(res, r.status, formatUpstreamError(r), { sethuStatus: r.status, ms: r.ms });
    const shareId = crypto.randomBytes(4).toString('hex');
    shares.set(shareId, {
      presentation: r.data.presentation,
      audience: body.audience || '',
      nonce: body.nonce || '',
      createdAt: new Date().toISOString()
    });
    return sendJson(res, r.status, {
      ...r.data,
      share_url: `${origin}/share/${shareId}`
    }, { sethuStatus: r.status, ms: r.ms });
  }

  if (req.method === 'GET' && pathname.startsWith('/api/share/')) {
    const shareId = decodeURIComponent(pathname.slice('/api/share/'.length));
    const share = shares.get(shareId);
    if (!share) return sendJson(res, 404, { error: 'Shared presentation not found' });
    return sendJson(res, 200, share);
  }

  if (req.method === 'POST' && pathname === '/api/verify') {
    const body = await readBody(req);
    let parsedBundle = null;
    if (typeof body.credential === 'string' && body.credential.trim().startsWith('{')) {
      try {
        const obj = JSON.parse(body.credential);
        if (obj?.type === 'StartSethuTrustBundle' && Array.isArray(obj.presentations)) parsedBundle = obj;
      } catch { /* fall through as single SD-JWT */ }
    }

    if (parsedBundle) {
      let totalMs = 0;
      const items = [];
      for (const p of parsedBundle.presentations) {
        const r = await sethu.sethuRequest('POST', '/v1/verify', {
          body: { credential: p.presentation, audience: body.audience, nonce: body.nonce },
          auth: false
        });
        totalMs += r.ms;
        if (!r.ok && !r.data?.checks) {
          return sendJson(res, r.status, formatUpstreamError(r), { sethuStatus: r.status, ms: totalMs });
        }
        const rep = r.data || {};
        const summary = summarizeVerifyReport(rep, p.schema_id);
        items.push({
          ...summary,
          valid: Boolean(rep.valid),
          issuer: rep.issuer,
          holder: rep.holder,
          claims: rep.claims || {},
          checks: rep.checks || []
        });
      }

      const seenSchemas = new Set();
      let totalEarned = 0;
      for (const it of items) {
        if (it.valid && !seenSchemas.has(it.schema_id)) {
          seenSchemas.add(it.schema_id);
          totalEarned += it.weight;
        }
      }

      const checkOrder = (items[0]?.checks || []).map((c) => c.name);
      const aggregatedChecks = checkOrder.map((name) => {
        const failures = items
          .map((it) => ({ it, c: (it.checks || []).find((x) => x.name === name) }))
          .filter(({ c }) => c && !c.passed);
        if (!failures.length) return { name, passed: true, detail: '' };
        return {
          name,
          passed: false,
          detail: failures.map(({ it, c }) => `${it.short_name}: ${c.detail || 'failed'}`).join('; ')
        };
      });

      const mergedClaims = {};
      for (const it of items) {
        for (const [k, v] of Object.entries(it.claims || {})) {
          if (k !== 'id' && !k.startsWith('_')) mergedClaims[k] = v;
        }
      }

      const anyRevoked = items.some((it) => it.status === 'Revoked');
      const anySuspended = items.some((it) => it.status === 'Suspended');
      const statusLabel = anyRevoked ? 'Partial / Revoked' : anySuspended ? 'Partial / Suspended' : 'Active';

      return sendJson(res, 200, {
        bundle: true,
        valid: items.length > 0 && items.every((it) => it.valid),
        issuer: items.map((it) => it.short_name).join(' + '),
        holder: items[0]?.holder || parsedBundle.holder_did,
        schema_id: items.map((it) => it.schema_id).join(', '),
        schema_name: items.map((it) => it.short_name).join(' + '),
        score_weight: totalEarned,
        max_schema_weight: config.SCHEMAS_CONFIG.reduce((sum, s) => sum + s.weight, 0),
        signature_valid: items.every((it) => it.signature_valid),
        status: statusLabel,
        claims: mergedClaims,
        checks: aggregatedChecks,
        items
      }, { sethuStatus: 200, ms: totalMs });
    }

    const r = await sethu.sethuRequest('POST', '/v1/verify', { body, auth: false });
    if (!r.ok && !r.data?.checks) {
      return sendJson(res, r.status, formatUpstreamError(r), { sethuStatus: r.status, ms: r.ms });
    }
    const report = r.data || {};
    const summary = summarizeVerifyReport(report);
    return sendJson(res, r.status, {
      ...report,
      schema_name: summary.schema_name,
      score_weight: summary.earned_weight,
      max_schema_weight: summary.weight,
      signature_valid: summary.signature_valid,
      status: summary.status
    }, { sethuStatus: r.status, ms: r.ms });
  }

  if (req.method === 'POST' && pathname === '/api/proof') {
    const body = await readBody(req);
    let tokenToInspect = body.credential;
    if (typeof tokenToInspect === 'string' && tokenToInspect.trim().startsWith('{')) {
      try {
        const obj = JSON.parse(tokenToInspect);
        if (obj?.type === 'StartSethuTrustBundle' && obj.presentations?.length) {
          tokenToInspect = obj.presentations[0].presentation;
        }
      } catch { /* ignore */ }
    }
    const { header, payload } = sethu.decodeSdJwtClaims(tokenToInspect);
    if (!payload || !payload.issuer) {
      return sendJson(res, 400, { error: 'Could not decode credential token' });
    }
    const didRes = await sethu.getCachedDids();
    const didMap = new Map((didRes.data?.dids || []).map((d) => [d.did, d]));

    const buildDidInfo = (did) => {
      const d = didMap.get(did);
      if (!d) return { found: false, did: did || 'unknown', error: 'not_found', url: `${config.SETHU_API_URL}/v1/dids` };
      return {
        found: true,
        did: d.did,
        created: payload.validFrom || new Date().toISOString(),
        versionId: 'live',
        deactivated: Boolean(d.deactivated),
        keyId: d.document?.verificationMethod?.[0]?.id || `${d.did}#key-1`,
        url: `${config.SETHU_API_URL}/v1/dids`
      };
    };

    const rawSchemaRef = payload.credentialSchema?.id || payload.vct || '';
    const schemaId = rawSchemaRef.includes('/schemas/') ? rawSchemaRef.split('/schemas/').pop() : rawSchemaRef;
    const schemaUrl = rawSchemaRef.startsWith('http')
      ? rawSchemaRef
      : `${config.SETHU_API_URL}/schemas/${encodeURIComponent(schemaId)}`;

    const statusEntries = Array.isArray(payload.credentialStatus) ? payload.credentialStatus : [];
    const statusRows = await Promise.all(statusEntries.map(async (entry) => {
      const listUrl = entry.statusListCredential || entry.id?.split('#')[0];
      const index = Number(entry.statusListIndex);
      const info = listUrl ? await sethu.getStatusListInfo(listUrl) : { url: '', error: 'Missing status list', bitstring: null };
      if (info.error || !info.bitstring) {
        return { purpose: entry.statusPurpose, index, url: info.url || listUrl, error: info.error || 'Unreadable list' };
      }
      return {
        purpose: entry.statusPurpose,
        index,
        bit: sethu.bitAt(info.bitstring, index),
        url: info.url,
        builtAt: info.builtAt
      };
    }));

    return sendJson(res, 200, {
      issuer: buildDidInfo(payload.issuer),
      holder: buildDidInfo(body.holder || payload.credentialSubject?.id),
      signedWithKey: header.kid,
      schema: { id: schemaId, url: schemaUrl },
      status: statusRows,
      credentialId: payload.id || payload.jti,
      issuedAt: payload.validFrom
    });
  }

  if (req.method === 'POST' && ['/api/suspend', '/api/reinstate', '/api/revoke'].includes(pathname)) {
    const action = pathname.slice('/api/'.length);
    const body = await readBody(req);
    const credId = body.credential_id;
    if (!credId) return sendJson(res, 400, { error: 'credential_id is required' });
    const r = await sethu.sethuRequest('POST', `/v1/credentials/${encodeURIComponent(credId)}/${action}`, { body: {} });
    if (r.ok) sethu.invalidateCredentialCaches();
    if (!r.ok) return sendJson(res, r.status, formatUpstreamError(r), { sethuStatus: r.status, ms: r.ms });
    return sendJson(res, r.status, r.data, { sethuStatus: r.status, ms: r.ms });
  }

  return sendJson(res, 404, { error: `Unknown API route: ${req.method} ${pathname}` });
}

module.exports = { handleApi, sendJson, originOf };
