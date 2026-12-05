// StartSethu: Startup & MSME Business Trust Bridge on Sethu.
// All schema IDs, issuer DIDs, audiences, and Sethu URLs are loaded dynamically from /api/config (.env + live Sethu schemas).

const CLAIM_LABELS = {
  legal_name: 'Legal Name',
  trade_name: 'Trade Name',
  taxpayer_type: 'Taxpayer Type',
  gstin: 'GSTIN',
  constitution_of_business: 'Constitution',
  registration_date: 'Registration Date',
  principal_place_state: 'Principal State',
  centre_jurisdiction: 'Centre Jurisdiction',
  state_jurisdiction: 'State Jurisdiction',
  nature_of_business: 'Nature of Business',
  pan: 'PAN',
  enterprise_name: 'Enterprise Name',
  udyam_number: 'Udyam Number',
  organisation_type: 'Organisation Type',
  enterprise_type: 'Enterprise Type',
  classification_year: 'Classification Year',
  major_activity: 'Major Activity',
  social_category: 'Social Category',
  nic_code: 'NIC Activity Code',
  state: 'State',
  district: 'District',
  date_of_incorporation: 'Incorporation Date',
  date_of_commencement: 'Commencement Date',
  date_of_udyam_registration: 'Udyam Reg. Date',
  entity_name: 'Startup Entity Name',
  dpiit_recognised: 'DPIIT Recognised',
  valid_until: 'Valid Until',
  recognition_number: 'DIPP Number',
  entity_type: 'Entity Type',
  incorporation_number: 'CIN / Reg. Number',
  incorporation_date: 'Incorporation Date',
  recognition_date: 'Recognition Date',
  industry: 'Industry',
  sector: 'Sector'
};
const CLAIM_ORDER = Object.keys(CLAIM_LABELS);

// Optional UI formatting hints/defaults for test-data forms (schema structure & rules come from Sethu schemaDoc)
const FIELD_HINTS = {
  gstin: { mono: true, gen: randomGstin },
  pan: { mono: true, default: 'AABCG1234A' },
  registration_date: { default: '2021-07-01' },
  principal_place_state: { default: 'Maharashtra' },
  state_jurisdiction: { default: 'Mumbai North' },
  udyam_number: { mono: true, gen: randomUdyam },
  classification_year: { mono: true, default: '2025-26' },
  nic_code: { mono: true, default: '10799' },
  state: { default: 'Maharashtra' },
  district: { default: 'Jalna' },
  date_of_incorporation: { default: '2019-03-01' },
  date_of_udyam_registration: { default: '2020-04-12' },
  recognition_number: { mono: true, gen: randomDipp },
  incorporation_date: { default: '2021-03-01' },
  recognition_date: { default: '2022-01-15' },
  valid_until: { default: '2030-08-15' },
  industry: { default: 'IT & SaaS' },
  sector: { default: 'AI & Enterprise Tech' },
  enterprise_type: { default: 'Small' }
};

const OPTIONAL_FORM_FIELDS = ['trade_name', 'state_jurisdiction', 'sector', 'state'];

// Relying-party quick presets on Step 2 (Share); bank audience is hydrated from /api/config
const REQUESTS = {
  bank: {
    name: 'SBI Loan Desk',
    audience: '',
    summary: 'GSTIN, PAN, Udyam, DIPP',
    asks: ['gstin', 'pan', 'constitution_of_business', 'udyam_number', 'nic_code', 'recognition_number'],
    why: 'Needs verified GSTIN, PAN, or Udyam/DIPP identifiers for MSME credit underwriting. Jurisdictions and dates stay masked.'
  },
  supplier: {
    name: 'Enterprise Supplier',
    audience: 'enterprise-supplier',
    summary: 'GSTIN, State, Udyam',
    asks: ['gstin', 'trade_name', 'principal_place_state', 'udyam_number', 'state'],
    why: 'Confirms GSTIN, trade name, and operating state for vendor onboarding. PAN and incorporation details stay hidden.'
  },
  scheme: {
    name: 'Govt Scheme',
    audience: 'govt-scheme-portal',
    summary: 'Udyam, NIC Code, DIPP',
    asks: ['udyam_number', 'nic_code', 'social_category', 'recognition_number', 'industry'],
    why: 'Verifies MSME NIC activity or Startup India DIPP recognition for public procurement and subsidy eligibility.'
  },
  investor: {
    name: 'Investor Due Diligence',
    audience: 'investor-dd',
    summary: 'DIPP, Entity Type, GSTIN, PAN',
    asks: ['recognition_number', 'entity_type', 'incorporation_number', 'industry', 'sector', 'gstin', 'constitution_of_business', 'pan'],
    why: 'Verifies statutory startup recognition, corporate constitution, and tax registration during funding due diligence.'
  }
};

const CHECKS = {
  format:            ['Format',            'A well-formed SD-JWT business credential'],
  signature:         ['Signature',         "Signed by the authority DID's Ed25519 key"],
  issuer_did_active: ['Issuer DID active', 'The authority DID exists and is active on Sethu'],
  issuer_approved:   ['Issuer approved',   'The authority is approved to issue this schema'],
  schema_match:      ['Schema match',      'Claims match the registered statutory schema'],
  validity_period:   ['Validity period',   "Within the credential's valid dates"],
  revocation_status: ['Not revoked',       'Revocation status list on Sethu'],
  suspension_status: ['Not suspended',     'Suspension status list on Sethu'],
  holder_binding:    ['Holder binding',    'Presented by the business DID for this audience and nonce']
};

const SCHEMAS = {};
let SCHEMA_ORDER = [];

const state = {
  config: {},
  dids: [],
  selectedSchemaId: '',
  wallet: [],            // held credentials for the selected business, newest first
  active: null,          // { record, schemaId, always: {}, disclosable: {} }
  bundleActive: false,   // true when sharing combined Trust Score bundle of all active schemas
  bundleItems: [],       // decoded items in the bundle
  allCredentials: [],    // all StartSethu credentials across businesses (Step 4 & lookup)
  requestKey: 'bank',
  lastPresentation: null,
  manageSource: '',
  manageWanted: ''
};

const $ = (id) => document.getElementById(id);

// ---------- Small DOM helpers ----------
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null) node.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c !== null && c !== undefined) node.append(c);
  }
  return node;
}

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 2600);
}

function label(key) {
  return CLAIM_LABELS[key] || key.replace(/_/g, ' ');
}

function formatValue(v) {
  if (v === true || v === 'true') return 'Yes';
  if (v === false || v === 'false') return 'No';
  if (v === null || v === undefined || v === '') return '—';
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
}

function sortClaims(keys) {
  return [...keys].sort((a, b) => {
    const ia = CLAIM_ORDER.indexOf(a), ib = CLAIM_ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
}

function randomDigits(len) {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % Math.pow(10, len);
  return String(n).padStart(len, '0');
}

function randomGstin() { return `27AABCG${randomDigits(4)}A1Z5`; }
function randomUdyam() { return `UDYAM-MH-04-${randomDigits(7)}`; }
function randomDipp() { return `DIPP${randomDigits(5)}`; }

function randomNonce() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return 'n-' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function setBusy(btn, busy, text) {
  if (busy) {
    btn.dataset.label = btn.textContent;
    btn.textContent = text;
    btn.disabled = true;
  } else {
    btn.textContent = btn.dataset.label || btn.textContent;
    btn.disabled = false;
  }
}

// ---------- Schema hydration from /api/config ----------
function buildFieldsFromSchema(schemaCfg) {
  const doc = schemaCfg.schemaDoc || {};
  const props = doc.properties || {};
  const requiredSet = new Set(doc.required || []);
  const disclosableSet = new Set(doc['x-sethu-disclosable'] || []);

  const keys = Object.keys(props).filter(
    (k) => requiredSet.has(k) || OPTIONAL_FORM_FIELDS.includes(k)
  );
  const ordered = sortClaims(keys);
  // Put always-shown fields before hideable fields for clean visual grouping
  ordered.sort((a, b) => Number(disclosableSet.has(a)) - Number(disclosableSet.has(b)));

  return ordered.map((key) => {
    const def = props[key] || {};
    const hint = FIELD_HINTS[key] || {};
    const type = def.type === 'boolean'
      ? 'boolean'
      : Array.isArray(def.enum)
        ? 'select'
        : def.format === 'date'
          ? 'date'
          : 'text';
    return {
      key,
      label: label(key),
      type,
      options: def.enum || null,
      visibility: disclosableSet.has(key) ? 'hideable' : 'always',
      fromHolder: key === schemaCfg.nameKey || key === 'trade_name',
      mono: Boolean(hint.mono),
      gen: hint.gen || null,
      default: hint.default || (Array.isArray(def.enum) ? def.enum[0] : (def.type === 'boolean' ? 'true' : ''))
    };
  });
}

function hydrateSchemas(schemasList) {
  for (const k of Object.keys(SCHEMAS)) delete SCHEMAS[k];
  SCHEMA_ORDER = [];
  for (const s of schemasList || []) {
    SCHEMAS[s.id] = {
      ...s,
      fields: buildFieldsFromSchema(s)
    };
    SCHEMA_ORDER.push(s.id);
  }
  if (!state.selectedSchemaId || !SCHEMAS[state.selectedSchemaId]) {
    state.selectedSchemaId = state.config.defaultSchemaId || SCHEMA_ORDER[0] || '';
  }
}

// ---------- Business Trust Score (dynamic from configured schema weights) ----------
function maxTrustScore() {
  return SCHEMA_ORDER.reduce((sum, sid) => sum + (SCHEMAS[sid]?.weight || 0), 0) || 100;
}

function trustTier(score, maxScore) {
  if (score >= maxScore && maxScore > 0) return { label: 'Full Startup & MSME Trust Passport', cls: 'tier-3' };
  if (score >= Math.round(maxScore * 0.6)) return { label: 'Bank & Supplier Ready', cls: 'tier-2' };
  if (score >= 20) return { label: 'Baseline Compliance', cls: 'tier-1' };
  return { label: 'Unverified', cls: 'tier-0' };
}

function normalizeSchemaId(raw) {
  if (!raw) return '';
  return raw.includes('/schemas/') ? raw.split('/schemas/').pop() : raw;
}

function computeTrustScore(creds) {
  const activeBySchema = {};
  const suspendedBySchema = {};
  for (const c of creds || []) {
    const sid = normalizeSchemaId(c.schema_id || decodeCredential(c.credential).schemaId);
    const schema = SCHEMAS[sid];
    if (!schema || c.revoked) continue;
    activeBySchema[sid] = schema.weight;
    if (c.suspended) suspendedBySchema[sid] = true;
  }

  const maxScore = maxTrustScore();
  let total = 0;
  const breakdown = SCHEMA_ORDER.map((sid) => {
    const s = SCHEMAS[sid];
    const pts = activeBySchema[sid] || 0;
    total += pts;
    return { id: sid, shortName: s.shortName, pts, max: s.weight, suspended: !!suspendedBySchema[sid] };
  });
  total = Math.min(maxScore, total);

  return {
    total,
    maxScore,
    tier: trustTier(total, maxScore),
    breakdown
  };
}

function didLabelFor(did) {
  const d = state.dids.find((x) => x.did === did);
  return d ? d.label : did;
}

function renderTrustBanner(container, creds, businessName) {
  if (!container) return;
  const s = computeTrustScore(creds);
  const pct = s.maxScore > 0 ? Math.round((s.total / s.maxScore) * 100) : 0;

  const banner = el('div', { class: 'trust-banner' },
    el('div', { class: 'trust-banner-head' },
      el('div', { class: 'trust-title-group' },
        el('span', { class: 'trust-title' }, 'Business Trust Score'),
        el('span', { class: 'trust-score-num' }, `${s.total} / ${s.maxScore}`),
        businessName ? el('span', { class: 'trust-business-name' }, `· ${businessName}`) : null
      ),
      el('span', { class: `trust-tier-badge ${s.tier.cls}` }, s.tier.label)
    ),
    el('div', { class: 'trust-bar-track', role: 'progressbar', 'aria-valuenow': String(s.total), 'aria-valuemin': '0', 'aria-valuemax': String(s.maxScore) },
      el('div', { class: 'trust-bar-fill', style: `width: ${pct}%` })
    ),
    el('div', { class: 'trust-chips' },
      ...s.breakdown.map((b) => el('span', {
        class: `trust-chip${b.suspended ? ' suspended' : b.pts > 0 ? ' earned' : ''}`
      }, `${b.shortName}: ${b.pts}/${b.max}${b.suspended ? ' · Suspended' : ''}`))
    )
  );
  container.replaceChildren(banner);
}

// ---------- API console ----------
function abbreviate(value) {
  if (typeof value === 'string' && value.length > 90) {
    return `${value.slice(0, 48)}…(${value.length.toLocaleString()} chars)`;
  }
  if (Array.isArray(value)) return value.map(abbreviate);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, abbreviate(v)]));
  }
  return value;
}

const apiCalls = {};

function renderApi(step, call) {
  apiCalls[step] = call;
  const { method, path, auth, request, response, status, ms, note } = call;
  const full = !!call.full;
  const show = (v) => JSON.stringify(full ? v : abbreviate(v), null, 2);
  const ok = status >= 200 && status < 300;

  $(`api-${step}`).replaceChildren(
    el('div', { class: 'api-head' },
      el('span', { class: 'api-title' }, 'Sethu API'),
      el('span', { class: 'api-method' }, method),
      el('span', { class: 'api-path' }, path),
      response === undefined
        ? el('span', { class: 'api-status' }, '…')
        : el('span', { class: `api-status ${ok ? 'ok' : 'err'}` },
            status ? `HTTP ${status}${ms !== undefined ? ` · ${ms} ms` : ''}` : 'No response from Sethu'),
      el('span', { class: 'api-auth' }, auth ? 'Authorization: Bearer sk_sethu_…' : 'Public · no API key'),
      response === undefined ? null : el('button', {
        class: 'api-toggle', type: 'button',
        onclick: () => renderApi(step, { ...call, full: !full })
      }, full ? 'Shorten' : 'Show full')
    ),
    el('div', { class: 'api-body' },
      el('div', {}, el('span', { class: 'api-title' }, 'Request'),
        el('pre', {}, request ? show(request) : '(no body)')),
      el('div', {}, el('span', { class: 'api-title' }, 'Response from Sethu'),
        el('pre', {}, response === undefined ? 'Waiting…' : show(response)))
    ),
    ...(note ? [el('div', { class: 'api-note' }, note)] : [])
  );
}

function sethuMeta(res) {
  const status = Number(res.headers.get('X-Sethu-Status')) || undefined;
  const ms = Number(res.headers.get('X-Sethu-Ms'));
  return { status, ms: Number.isFinite(ms) && res.headers.has('X-Sethu-Ms') ? ms : undefined };
}

function renderApiEmpty(step, method, path) {
  $(`api-${step}`).replaceChildren(
    el('div', { class: 'api-head' },
      el('span', { class: 'api-title' }, 'Sethu API'),
      el('span', { class: 'api-method' }, method),
      el('span', { class: 'api-path' }, path)),
    el('div', { class: 'api-empty' }, 'Run this step to see the request and response.')
  );
}

async function callApi(step, local, sethu, body, { shown = (d) => d, note } = {}) {
  renderApi(step, { ...sethu, request: body });
  const res = await fetch(local, body
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    : {});
  const data = await res.json().catch(() => ({}));
  const meta = sethuMeta(res);
  renderApi(step, {
    ...sethu, ...meta, request: body, note,
    response: res.ok ? shown(data) : (data.details || { error: data.error }),
    status: meta.status || (res.ok ? undefined : res.status)
  });
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.details = data.details;
    throw err;
  }
  return data;
}

// ---------- SD-JWT decoding (display only; Sethu does real verification) ----------
function b64urlJson(segment) {
  const b64 = segment.replace(/-/g, '+').replace(/_/g, '/');
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

function decodeCredential(sdJwt) {
  const out = { always: {}, disclosable: {}, schemaId: '' };
  if (!sdJwt) return out;
  const [jwt, ...disclosures] = sdJwt.split('~');
  try {
    const payload = b64urlJson(jwt.split('.')[1]);
    out.schemaId = normalizeSchemaId(payload.vct || payload.vc?.credentialSchema?.id || payload.credentialSchema?.id || '');
    const subject = payload.credentialSubject || payload.vc?.credentialSubject || {};
    for (const [k, v] of Object.entries(subject)) {
      if (k !== 'id' && !k.startsWith('_')) out.always[k] = v;
    }
  } catch { /* not a JWT we can read */ }
  for (const d of disclosures) {
    if (!d) continue;
    try {
      const arr = b64urlJson(d);
      if (Array.isArray(arr) && arr.length >= 3) out.disclosable[arr[1]] = arr[2];
    } catch { /* key-binding JWT or other segment */ }
  }
  return out;
}

// ---------- Navigation ----------
function goTo(step, { scroll = true } = {}) {
  for (const btn of document.querySelectorAll('.step')) {
    btn.classList.toggle('active', btn.dataset.step === step);
  }
  for (const link of document.querySelectorAll('.nav-link')) {
    link.classList.toggle('active', link.dataset.goto === step);
  }
  for (const panel of document.querySelectorAll('.panel')) {
    panel.hidden = panel.id !== `panel-${step}`;
  }
  if (step === 'share') loadWallet();
  if (step === 'revoke') loadCredentialsList();
  if (scroll) window.scrollTo({ top: Math.max(0, document.querySelector('.steps').offsetTop - 130), behavior: 'smooth' });
}

function markDone(step) {
  document.querySelector(`.step[data-step="${step}"]`)?.classList.add('done');
}

// ---------- Config & Network status ----------
async function loadConfig() {
  try {
    const res = await fetch('/api/config');
    state.config = await res.json();
    const h = state.config.health || {};
    const up = h.status === 'ok' || h.chain === 'ok';
    $('networkDot').className = `dot ${up ? 'ok' : 'down'}`;
    $('network').classList.toggle('is-down', !up);
    $('networkText').textContent = up ? 'Sethu sandbox · online' : 'Sethu sandbox · unreachable';

    if (state.config.sethuApiUrl && $('footerApiUrl')) {
      $('footerApiUrl').textContent = state.config.sethuApiUrl;
    }
    if (state.config.defaultAudience) {
      REQUESTS.bank.audience = state.config.defaultAudience;
    }
    hydrateSchemas(state.config.schemas || []);
    renderSchemaPicker();
    renderSchemaFields();
  } catch {
    $('networkDot').className = 'dot down';
    $('network').classList.add('is-down');
    $('networkText').textContent = 'Demo server not reachable';
  }
  $('schemaIdLabel').textContent = state.selectedSchemaId || '—';
}

// ---------- DIDs ----------
function shortDid(did) {
  return did.length > 28 ? `${did.slice(0, 18)}…${did.slice(-6)}` : did;
}

function didOption(d) {
  return el('option', { value: d.did }, `${d.label || 'Unnamed'} · ${shortDid(d.did)}`);
}

function fillDidSelect(select, dids, preferred) {
  const current = select.value;
  if (!dids.length) {
    select.replaceChildren(el('option', { value: '' }, 'None yet'));
    return;
  }
  select.replaceChildren(...dids.map(didOption));
  const pick = [preferred, current].find((v) => v && dids.some((d) => d.did === v));
  if (pick) select.value = pick;
}

function fillIssuerSelectForSchema(schemaId) {
  const schema = SCHEMAS[schemaId];
  const issuers = state.dids.filter((d) => d.role === 'issuer');
  const matching = schema ? issuers.filter((d) => d.did === schema.issuerDid) : issuers;
  fillDidSelect($('issuerDid'), matching.length ? matching : issuers, schema?.issuerDid || state.config.defaultIssuerDid);
}

async function loadDids({ selectHolder } = {}) {
  try {
    const res = await fetch('/api/dids');
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    state.dids = (data.dids || []).filter((d) => !d.deactivated);
  } catch (err) {
    toast(`Could not load DIDs: ${err.message}`);
    state.dids = [];
  }
  const holders = state.dids.filter((d) => d.role === 'holder');
  fillIssuerSelectForSchema(state.selectedSchemaId);
  fillDidSelect($('holderDid'), holders, selectHolder || state.config.defaultHolderDid || holders[0]?.did);
  fillDidSelect($('walletHolder'), holders, selectHolder || $('holderDid').value);
  syncBusinessNameToForm();
  onHolderChange();
}

async function fetchWallet(holder) {
  const res = await fetch(`/api/wallet?holder=${encodeURIComponent(holder)}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return (data.credentials || []).filter((c) => Boolean(SCHEMAS[normalizeSchemaId(c.schema_id)]));
}

// ---------- Step 1: Schema picker & dynamic fields ----------
function renderSchemaPicker() {
  const box = $('schemaPicker');
  box.replaceChildren(...SCHEMA_ORDER.map((id) => {
    const s = SCHEMAS[id];
    const active = id === state.selectedSchemaId;
    return el('button', {
      type: 'button',
      class: 'schema-card',
      role: 'radio',
      'aria-checked': String(active),
      onclick: () => selectSchema(id)
    },
      el('div', { class: 'schema-card-top' },
        el('span', { class: 'schema-card-title' }, s.name),
        el('span', { class: 'schema-weight-pill' }, `+${s.weight} pts`)
      ),
      el('span', { class: 'schema-card-sub' }, `${s.issuerName} · ${s.summary}`)
    );
  }));
}

function selectSchema(schemaId) {
  state.selectedSchemaId = schemaId;
  const schema = SCHEMAS[schemaId];
  if (!schema) return;
  renderSchemaPicker();
  $('schemaIdLabel').textContent = schema.id;
  fillIssuerSelectForSchema(schemaId);
  renderSchemaFields();
  syncBusinessNameToForm();
  onHolderChange();
}

function renderSchemaFields() {
  const schema = SCHEMAS[state.selectedSchemaId];
  const box = $('schemaFieldsContainer');
  if (!schema) {
    box.replaceChildren();
    $('schemaDisclosureHint').textContent = '';
    return;
  }

  box.replaceChildren(...schema.fields.map((f) => {
    const inputId = `claim_${f.key}`;
    let control;
    if (f.type === 'select') {
      control = el('select', { id: inputId, required: true },
        ...(f.options || []).map((opt) => el('option', { value: opt, ...(opt === f.default ? { selected: true } : {}) }, opt))
      );
    } else if (f.type === 'boolean') {
      control = el('select', { id: inputId, required: true },
        el('option', { value: 'true', selected: true }, 'Yes (Recognised)'),
        el('option', { value: 'false' }, 'No')
      );
    } else {
      const val = f.gen ? f.gen() : (f.default || '');
      control = el('input', {
        id: inputId,
        type: f.type,
        value: val,
        class: f.mono ? 'mono' : '',
        required: true
      });
    }
    const pill = el('span', {
      class: `vis-pill ${f.visibility === 'always' ? 'vis-always' : 'vis-hideable'}`
    }, f.visibility === 'always' ? 'always shown' : 'hideable');
    return el('label', { class: 'field' },
      el('span', { class: 'field-head' }, el('span', {}, f.label), pill),
      control
    );
  }));

  const alwaysList = schema.fields.filter((f) => f.visibility === 'always').map((f) => f.label).join(', ');
  const hideList = schema.fields.filter((f) => f.visibility === 'hideable').map((f) => f.label).join(', ');
  $('schemaDisclosureHint').textContent =
    `Weight: +${schema.weight} pts · Always shown: ${alwaysList || 'None'} · Selectively hideable: ${hideList || 'None'}.`;
}

function syncBusinessNameToForm() {
  const schema = SCHEMAS[state.selectedSchemaId];
  const d = state.dids.find((x) => x.did === $('holderDid').value);
  if (!schema || !d?.label) return;
  for (const f of schema.fields) {
    if (f.fromHolder) {
      const input = $(`claim_${f.key}`);
      if (input) input.value = d.label;
    }
  }
}

async function onHolderChange() {
  syncBusinessNameToForm();
  const holder = $('holderDid').value;
  const status = $('holderStatus');
  const btn = $('btnIssue');
  const schema = SCHEMAS[state.selectedSchemaId];
  if (!holder || !schema) { status.textContent = ''; return; }
  status.className = 'holder-status';
  status.textContent = 'Checking this business’s credentials on Sethu…';
  try {
    const creds = await fetchWallet(holder);
    if (holder !== $('holderDid').value) return;
    const score = computeTrustScore(creds);
    const activeSame = creds.find((c) => !c.revoked && c.schema_id === state.selectedSchemaId);
    if (activeSame) {
      status.className = 'holder-status warn';
      status.textContent = `Already holds an active ${schema.name} (Trust Score: ${score.total}/${score.maxScore}). You can still issue a new/updated credential or revoke the existing one in step 4.`;
      btn.disabled = false;
      setManageCred(activeSame.credential_id, 'picked from the business in step 1');
    } else {
      status.className = 'holder-status ok';
      status.textContent = `Current Trust Score: ${score.total}/${score.maxScore} (${score.tier.label}). Ready to issue ${schema.name} (+${schema.weight} pts).`;
      btn.disabled = false;
    }
  } catch (err) {
    status.className = 'holder-status bad';
    status.textContent = `Could not check credentials: ${err.message}`;
    btn.disabled = false;
  }
}

function toggleNewCitizen(show) {
  $('newCitizenBox').hidden = !show;
  $('btnNewHolder').hidden = show;
  if (show) { $('newCitizenName').value = ''; $('newCitizenName').focus(); }
}

async function createHolder() {
  const name = $('newCitizenName').value.trim();
  if (!name) { toast("Enter the business's legal name"); return; }
  const btn = $('btnCreateHolder');
  setBusy(btn, true, 'Creating…');
  try {
    const data = await callApi('issue', '/api/dids',
      { method: 'POST', path: '/v1/dids', auth: true },
      { subject_type: 'Organization', label: name, role: 'holder' });
    toggleNewCitizen(false);
    await loadDids({ selectHolder: data.did });
    renderSchemaFields();
    syncBusinessNameToForm();
    toast(`Created DID for ${name}`);
  } catch (err) {
    const existing = err.details?.error?.code === 'CONFLICT' && err.details.error.did;
    if (existing) {
      toggleNewCitizen(false);
      await loadDids({ selectHolder: existing });
      toast(`${name} already has a DID. Selected it.`);
    } else {
      toast(`Could not create DID: ${err.message}`);
    }
  } finally {
    setBusy(btn, false);
  }
}

async function issueCredential(e) {
  e.preventDefault();
  const btn = $('btnIssue');
  $('issueResult').hidden = true;
  const schema = SCHEMAS[state.selectedSchemaId];
  if (!schema) return;
  const claims = {};
  for (const f of schema.fields) {
    const input = $(`claim_${f.key}`);
    if (!input) continue;
    const raw = input.value.trim();
    if (!raw) continue;
    claims[f.key] = f.type === 'boolean' ? raw === 'true' : raw;
  }

  const body = {
    issuer_did: $('issuerDid').value.trim(),
    schema_id: schema.id,
    holder_did: $('holderDid').value.trim(),
    claims
  };

  setBusy(btn, true, 'Issuing… (waiting for the chain to commit)');
  try {
    const data = await callApi('issue', '/api/issue',
      { method: 'POST', path: '/v1/credentials', auth: true }, body);
    $('issuedCredId').textContent = data.credential_id;
    $('issuedCredFormat').textContent = data.format || 'vc+sd-jwt';
    $('issuedCredWeight').textContent = `+${schema.weight} pts`;
    $('issueResult').hidden = false;
    $('walletHolder').value = body.holder_did;
    setManageCred(data.credential_id, 'just issued in step 1');
    renderSchemaFields();
    syncBusinessNameToForm();
    markDone('issue');
    toast(`${schema.name} issued (+${schema.weight} pts)`);
    loadCredentialsList(data.credential_id);
  } catch (err) {
    toast(`Issue failed: ${err.message}`);
  } finally {
    setBusy(btn, false);
    onHolderChange();
  }
}

// ---------- Step 2: Share ----------
function uniquePerSchema(wallet, { onlyActive = false } = {}) {
  const bySchema = new Map();
  for (const c of wallet || []) {
    const sid = normalizeSchemaId(c.schema_id || decodeCredential(c.credential).schemaId);
    if (!SCHEMAS[sid]) continue;
    if (onlyActive && c.revoked) continue;
    if (!bySchema.has(sid)) bySchema.set(sid, c);
  }
  return SCHEMA_ORDER.map((sid) => bySchema.get(sid)).filter(Boolean);
}

async function loadWallet(preferCredId) {
  const holder = $('walletHolder').value;
  const status = $('walletStatus');
  const tabs = $('walletCredTabs');
  state.active = null;
  state.bundleActive = false;
  state.bundleItems = [];

  if (!holder) {
    renderTrustBanner($('shareTrustBanner'), [], '');
    tabs.hidden = true;
    renderDiscloseOptions();
    renderCredentialCard();
    return;
  }

  status.className = 'holder-status';
  status.textContent = 'Opening business wallet…';
  try {
    state.wallet = await fetchWallet(holder);
  } catch (err) {
    state.wallet = [];
    renderTrustBanner($('shareTrustBanner'), [], didLabelFor(holder));
    tabs.hidden = true;
    status.className = 'holder-status bad';
    status.textContent = `Could not load wallet: ${err.message}`;
    renderDiscloseOptions();
    renderCredentialCard();
    return;
  }
  if (holder !== $('walletHolder').value) return;

  renderTrustBanner($('shareTrustBanner'), state.wallet, didLabelFor(holder));

  const bundleCreds = uniquePerSchema(state.wallet, { onlyActive: true });
  const tabCreds = uniquePerSchema(state.wallet, { onlyActive: false });
  const active = state.wallet.filter((c) => !c.revoked);
  const current = (preferCredId && state.wallet.find((c) => c.credential_id === preferCredId))
    || active[0]
    || state.wallet[0];

  if (!current) {
    tabs.hidden = true;
    status.className = 'holder-status warn';
    status.textContent = 'This business has no credentials yet. Issue a credential in step 1.';
    renderDiscloseOptions();
    renderCredentialCard();
    return;
  }

  if (bundleCreds.length >= 2 && (!preferCredId || preferCredId === 'bundle')) {
    tabs.hidden = false;
    selectBundle(bundleCreds, tabCreds);
    return;
  }

  tabs.hidden = tabCreds.length <= 1 && bundleCreds.length < 2;
  selectCredential(current, tabCreds, bundleCreds);
}

function renderWalletTabs(selectedKey, tabCreds = uniquePerSchema(state.wallet), bundleCreds = uniquePerSchema(state.wallet, { onlyActive: true })) {
  const tabs = $('walletCredTabs');
  const score = computeTrustScore(state.wallet);
  const buttons = [];
  if (bundleCreds.length >= 2) {
    buttons.push(el('button', {
      type: 'button',
      class: `wallet-tab${selectedKey === 'bundle' ? ' active' : ''}`,
      onclick: () => selectBundle(bundleCreds, tabCreds)
    }, `Trust Bundle (${score.total}/${score.maxScore})`));
  }
  for (const c of tabCreds) {
    const schema = SCHEMAS[normalizeSchemaId(c.schema_id)];
    const title = schema ? `${schema.shortName} (+${schema.weight})` : 'Credential';
    buttons.push(el('button', {
      type: 'button',
      class: `wallet-tab${selectedKey === c.credential_id ? ' active' : ''}${c.revoked ? ' revoked' : ''}`,
      onclick: () => selectCredential(c, tabCreds, bundleCreds)
    }, c.revoked ? `${title} · Revoked` : title));
  }
  tabs.replaceChildren(...buttons);
}

function selectBundle(bundleCreds, tabCreds) {
  state.bundleActive = true;
  state.bundleItems = bundleCreds.map((record) => {
    const decoded = decodeCredential(record.credential);
    const schemaId = normalizeSchemaId(record.schema_id || decoded.schemaId);
    return { record, schemaId, ...decoded };
  });
  state.active = state.bundleItems[0] || null;

  const score = computeTrustScore(state.wallet);
  const names = state.bundleItems.map((it) => SCHEMAS[it.schemaId]?.shortName).filter(Boolean).join(' + ');
  const status = $('walletStatus');
  status.className = 'holder-status ok';
  status.textContent = `Bundling ${names} (${score.total}/${score.maxScore} Trust Score). Trust Score is proven automatically; choose only which optional fields to reveal.`;

  renderWalletTabs('bundle', tabCreds, bundleCreds);
  renderDiscloseOptions();
  applyRequest(state.requestKey);
}

function selectCredential(record, tabCreds, bundleCreds) {
  if (!record) return;
  state.bundleActive = false;
  state.bundleItems = [];
  const decoded = decodeCredential(record.credential);
  const schemaId = normalizeSchemaId(record.schema_id || decoded.schemaId);
  state.active = { record, schemaId, ...decoded };

  const status = $('walletStatus');
  if (record.revoked) {
    status.className = 'holder-status bad';
    status.textContent = 'This credential has been revoked by the authority. Verification will fail.';
  } else if (record.suspended) {
    status.className = 'holder-status warn';
    status.textContent = 'This credential is currently suspended.';
  } else {
    const schema = SCHEMAS[schemaId];
    status.className = 'holder-status ok';
    status.textContent = `${schema ? schema.name : 'Credential'} active on Sethu (+${schema?.weight || 0} Trust Score pts).`;
  }

  renderWalletTabs(record.credential_id, tabCreds, bundleCreds);
  setManageCred(record.credential_id, 'selected in step 2 wallet');
  renderDiscloseOptions();
  applyRequest(state.requestKey);
}

function renderRequestPicker() {
  $('requestPicker').replaceChildren(...Object.entries(REQUESTS).map(([key, r]) =>
    el('button', {
      class: 'request', type: 'button', role: 'radio', 'aria-checked': 'false',
      dataset: { request: key },
      onclick: () => applyRequest(key)
    },
      el('span', { class: 'request-name' }, r.name),
      el('span', { class: 'request-asks' }, r.summary)
    )
  ));
}

function renderDiscloseOptions() {
  const box = $('discloseList');
  let keys = [];
  let alwaysKeys = [];
  if (state.bundleActive && state.bundleItems.length) {
    const discSet = new Set();
    const alwSet = new Set();
    for (const it of state.bundleItems) {
      for (const k of Object.keys(it.disclosable)) discSet.add(k);
      for (const k of Object.keys(it.always)) alwSet.add(k);
    }
    keys = sortClaims([...discSet]);
    alwaysKeys = sortClaims([...alwSet]);
  } else if (state.active) {
    keys = sortClaims(Object.keys(state.active.disclosable));
    alwaysKeys = sortClaims(Object.keys(state.active.always));
  }

  if (!keys.length) {
    box.replaceChildren(el('p', { class: 'muted small' }, 'Select a credential to see which fields can be hidden.'));
    $('alwaysNote').textContent = '';
    return;
  }
  box.replaceChildren(...keys.map((k) =>
    el('label', { class: 'check' },
      el('input', { type: 'checkbox', value: k, onchange: onManualToggle }),
      el('span', {}, label(k))
    )
  ));
  const score = computeTrustScore(state.wallet);
  const alwaysText = alwaysKeys.length ? `Always included: ${alwaysKeys.map(label).join(', ')}.` : '';
  $('alwaysNote').textContent = state.bundleActive
    ? `${alwaysText} Trust Score (${score.total}/${score.maxScore}) is proven automatically by the active credentials.`
    : alwaysText;
}

function applyRequest(key) {
  state.requestKey = key;
  const r = REQUESTS[key];
  for (const b of document.querySelectorAll('.request')) {
    b.setAttribute('aria-checked', String(b.dataset.request === key));
  }
  $('requestWhy').textContent = r.why;
  for (const box of document.querySelectorAll('#discloseList input')) {
    box.checked = r.asks.includes(box.value);
  }
  $('presentAudience').value = r.audience || state.config.defaultAudience || 'sbi-loan-desk';
  $('presentNonce').value = randomNonce();
  $('presentationResult').hidden = true;
  renderCredentialCard();
}

function onManualToggle() {
  for (const b of document.querySelectorAll('.request')) b.setAttribute('aria-checked', 'false');
  $('requestWhy').textContent = 'Custom selective disclosure selection.';
  renderCredentialCard();
}

function selectedDisclosures() {
  return [...document.querySelectorAll('#discloseList input:checked')].map((i) => i.value);
}

function renderClaimRows(always, disclosable, sharedSet) {
  const all = { ...always, ...disclosable };
  return sortClaims(Object.keys(all)).map((k) => {
    const kind = k in always ? 'always' : sharedSet.has(k) ? 'shared' : 'hidden';
    const tag = { always: 'Always included', shared: 'Shared', hidden: 'Hidden' }[kind];
    return el('div', { class: `claim ${kind}` },
      el('span', { class: 'claim-name' }, label(k)),
      el('span', { class: 'claim-value' }, formatValue(all[k])),
      el('span', { class: 'claim-tag' }, tag)
    );
  });
}

function renderCredentialCard() {
  const body = $('licenceFields');
  if (!state.active) {
    $('licenceTitle').textContent = 'Business credential';
    $('licenceSub').textContent = 'Verifiable credential · issued by authority';
    body.replaceChildren(el('p', { class: 'empty' }, 'No credential in this wallet yet. Issue one in step 1.'));
    $('licenceId').textContent = '';
    $('licence').classList.remove('licence-revoked');
    $('licenceFormat').textContent = 'SD-JWT';
    $('btnPresent').disabled = true;
    return;
  }

  $('btnPresent').disabled = false;
  const shared = new Set(selectedDisclosures());

  if (state.bundleActive && state.bundleItems.length) {
    const score = computeTrustScore(state.wallet);
    $('licenceTitle').textContent = `Trust Score Bundle · ${score.total} / ${score.maxScore}`;
    $('licenceSub').textContent = state.bundleItems.map((it) => `${SCHEMAS[it.schemaId]?.shortName} (+${SCHEMAS[it.schemaId]?.weight})`).join(' · ');
    const nodes = [];
    for (const it of state.bundleItems) {
      const s = SCHEMAS[it.schemaId];
      nodes.push(el('div', { class: 'bundle-group-head' },
        el('span', {}, s ? s.name : it.schemaId),
        el('span', {}, `+${s?.weight || 0} pts`)
      ));
      nodes.push(...renderClaimRows(it.always, it.disclosable, shared));
    }
    body.replaceChildren(...nodes);
    $('licence').classList.remove('licence-revoked');
    $('licenceFormat').textContent = `SD-JWT ×${state.bundleItems.length}`;
    $('licenceId').textContent = `Combined Trust Proof · ${state.bundleItems.length} active credentials`;
    return;
  }

  const { always, disclosable, record, schemaId } = state.active;
  const schema = SCHEMAS[schemaId];
  $('licenceTitle').textContent = schema ? `${schema.name} (+${schema.weight} pts)` : 'Business credential';
  $('licenceSub').textContent = schema ? `Issued by ${schema.issuerName}` : 'Verifiable credential';

  body.replaceChildren(...renderClaimRows(always, disclosable, shared));
  $('licence').classList.toggle('licence-revoked', !!record.revoked);
  $('licenceFormat').textContent = record.revoked ? 'REVOKED'
    : Object.keys(disclosable).length ? 'SD-JWT' : 'VC-JWT';
  $('licenceId').textContent = record.credential_id;
}

async function createPresentation() {
  if (!state.active) return;
  const btn = $('btnPresent');
  const selected = selectedDisclosures();
  const nonce = $('presentNonce').value.trim();
  const audience = $('presentAudience').value.trim();

  const body = state.bundleActive && state.bundleItems.length
    ? {
        holder_did: state.active.record.holder_did,
        nonce,
        audience,
        items: state.bundleItems.map((it) => ({
          credential_id: it.record.credential_id,
          holder_did: it.record.holder_did,
          schema_id: it.schemaId,
          disclose: selected.filter((k) => k in it.disclosable)
        }))
      }
    : {
        credential_id: state.active.record.credential_id,
        holder_did: state.active.record.holder_did,
        disclose: selected,
        nonce,
        audience
      };

  setBusy(btn, true, 'Creating presentation…');
  try {
    const data = await callApi('share', '/api/present',
      { method: 'POST', path: '/v1/presentations', auth: true }, body, {
        shown: ({ share_url, ...sethu }) => sethu,
        note: state.bundleActive
          ? 'All active credentials are bundled as signed SD-JWTs with selective disclosure so the verifier proves the full Trust Score without reading masked fields.'
          : 'The QR code holds a short link created by this app. A phone that opens it fetches this presentation and sends it to POST /v1/verify itself.'
      });
    state.lastPresentation = { token: data.presentation, nonce: body.nonce, audience: body.audience };
    $('presentationOutput').value = data.presentation;
    renderQr(data.share_url);
    $('shareUrl').textContent = data.share_url;
    $('shareUrl').href = data.share_url;
    $('presentationResult').hidden = false;
    markDone('share');
  } catch (err) {
    toast(`Could not create presentation: ${err.message}`);
  } finally {
    setBusy(btn, false);
  }
}

function renderQr(text) {
  const box = $('qr');
  box.replaceChildren();
  try {
    new QRCode(box, { text, width: 156, height: 156, correctLevel: QRCode.CorrectLevel.M });
  } catch {
    box.replaceChildren(el('div', { class: 'muted small', style: 'width:156px;padding:8px' },
      'QR code unavailable. Use the link below.'));
  }
}

function handToVerifier() {
  const p = state.lastPresentation;
  if (!p) return;
  $('verifyInput').value = p.token;
  $('verifyAudience').value = p.audience;
  $('verifyNonce').value = p.nonce;
  $('verifyResult').hidden = true;
}

// ---------- Step 3: Verify ----------
async function verify({ nonceOverride } = {}) {
  const credential = $('verifyInput').value.trim();
  if (!credential) { toast('Paste or create a presentation first'); return; }
  if (nonceOverride) $('verifyNonce').value = nonceOverride;

  const body = {
    credential,
    audience: $('verifyAudience').value.trim(),
    nonce: $('verifyNonce').value.trim()
  };
  const btn = $('btnVerify');
  $('verifyResult').hidden = false;
  setVerdict('pending', 'Checking with Sethu…', '');
  $('verifySummaryStrip').hidden = true;
  $('verifyTrustBanner').replaceChildren();
  $('receivedClaims').replaceChildren();
  $('hiddenClaims').replaceChildren();
  $('checksList').replaceChildren();
  $('checksSummary').textContent = '';
  $('proofBox').replaceChildren();

  setBusy(btn, true, 'Verifying…');
  try {
    const res = await fetch('/api/verify', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({}));
    const report = data.checks ? data : data.details?.checks ? data.details : null;
    const meta = sethuMeta(res);
    renderApi('verify', { method: 'POST', path: '/v1/verify', auth: false, request: body,
      response: report || data.details || data, ...meta, status: meta.status || res.status });
    if (!report) throw new Error(data.error || 'No verification report returned');
    await renderReport(report, credential);
    loadProof($('proofBox'), credential, report.holder);
    markDone('verify');
  } catch (err) {
    setVerdict('fail', 'Could not verify', err.message);
  } finally {
    setBusy(btn, false);
  }
}

function setVerdict(kind, title, sub) {
  $('verdict').className = `verdict ${kind}`;
  $('verdictMark').textContent = kind === 'pass' ? '✓' : kind === 'fail' ? '✕' : '…';
  $('verdictTitle').textContent = title;
  $('verdictSub').textContent = sub;
}

async function renderReport(report, token) {
  const checks = report.checks || [];
  const failed = checks.filter((c) => !c.passed);
  const isBundle = Boolean(report.bundle && Array.isArray(report.items));
  const maxScore = maxTrustScore();

  if (report.valid) {
    setVerdict(
      'pass',
      isBundle
        ? `Valid Trust Score Bundle · ${report.score_weight} / ${maxScore} pts`
        : 'Valid business credential',
      `Issuer ${report.issuer || '—'}  ·  Holder ${report.holder || '—'}`
    );
  } else {
    const names = failed.map((c) => (CHECKS[c.name] || [c.name])[0]).join(', ');
    setVerdict('fail', isBundle ? 'Trust Bundle check failed' : 'Not valid', names ? `Failed: ${names}` : 'One or more checks failed');
  }

  const sid = normalizeSchemaId(report.schema_id);
  const schema = SCHEMAS[sid];
  const scoreWeight = isBundle ? (report.score_weight ?? 0) : (report.valid ? (report.score_weight ?? schema?.weight ?? 0) : 0);
  const sigPassed = checks.find((c) => c.name === 'signature')?.passed;
  const statusLabel = report.status || (failed.some((c) => c.name === 'revocation_status') ? 'Revoked' : failed.some((c) => c.name === 'suspension_status') ? 'Suspended' : 'Active');

  const verifiedParts = isBundle
    ? report.items.filter((it) => it.valid).map((it) => `${it.short_name} +${it.weight}`).join(' · ') || 'None'
    : (schema?.shortName || 'Credential');

  const strip = $('verifySummaryStrip');
  strip.hidden = false;
  strip.replaceChildren(
    el('div', { class: 'summary-stat' },
      el('span', { class: 'summary-stat-label' }, 'Verified Trust Score'),
      el('span', { class: `summary-stat-val ${scoreWeight > 0 ? 'good' : 'bad'}` },
        isBundle
          ? `${scoreWeight} / ${maxScore} pts (${verifiedParts})`
          : (report.valid ? `+${scoreWeight} pts (${verifiedParts})` : '0 pts (Failed)'))
    ),
    el('div', { class: 'summary-stat' },
      el('span', { class: 'summary-stat-label' }, 'Issuer Signature'),
      el('span', { class: `summary-stat-val ${sigPassed ? 'good' : 'bad'}` }, sigPassed ? 'Valid' : 'Invalid')
    ),
    el('div', { class: 'summary-stat' },
      el('span', { class: 'summary-stat-label' }, 'Status'),
      el('span', { class: `summary-stat-val ${statusLabel === 'Active' ? 'good' : 'bad'}` }, statusLabel)
    )
  );

  if (isBundle) {
    const verifiedCreds = report.items.map((it) => ({
      schema_id: it.schema_id,
      revoked: !it.valid,
      suspended: it.status === 'Suspended'
    }));
    renderTrustBanner($('verifyTrustBanner'), verifiedCreds, didLabelFor(report.holder));
  } else if (report.holder) {
    try {
      const holderCreds = await fetchWallet(report.holder);
      renderTrustBanner($('verifyTrustBanner'), holderCreds, didLabelFor(report.holder));
    } catch { /* ignore */ }
  }

  const raw = report.claims || report.verified_claims || report.disclosed_claims || {};
  const received = Object.fromEntries(Object.entries(raw).filter(([k]) => k !== 'id' && !k.startsWith('_')));
  const recKeys = sortClaims(Object.keys(received));
  $('receivedClaims').replaceChildren(...(recKeys.length
    ? recKeys.flatMap((k) => [el('dt', {}, label(k)), el('dd', {}, formatValue(received[k]))])
    : [el('dt', { class: 'muted' }, 'No claims received')]));

  let hidden = [];
  if (isBundle) {
    const hideableSet = new Set();
    for (const it of report.items) {
      const def = SCHEMAS[normalizeSchemaId(it.schema_id)];
      if (def) for (const f of def.fields) if (f.visibility === 'hideable') hideableSet.add(f.key);
    }
    hidden = sortClaims([...hideableSet].filter((k) => !(k in received)));
  } else {
    const decoded = decodeCredential(token);
    const schemaDef = SCHEMAS[sid || decoded.schemaId];
    const allHideableKeys = schemaDef
      ? schemaDef.fields.filter((f) => f.visibility === 'hideable').map((f) => f.key)
      : Object.keys(state.active?.disclosable || {});
    hidden = sortClaims(allHideableKeys.filter((k) => !(k in received) && !(k in decoded.disclosable)));
  }

  $('hiddenClaims').replaceChildren(...(hidden.length
    ? hidden.map((k) => el('li', {}, el('span', {}, label(k)), el('span', {}, 'hash only')))
    : [el('li', { class: 'muted' }, 'Nothing hidden: every hideable field was shared.')]));

  $('checksSummary').textContent = `${checks.length - failed.length} of ${checks.length} passed`;
  $('checksList').replaceChildren(...checks.map((c) => {
    const [name, desc] = CHECKS[c.name] || [c.name, ''];
    const detail = !c.passed && (c.detail || c.message || c.reason);
    return el('li', { class: c.passed ? 'pass' : 'fail' },
      el('span', { class: 'mark' }, c.passed ? '✓' : '✕'),
      el('div', {},
        el('div', { class: 'check-name' }, name),
        el('div', { class: 'check-desc' }, detail ? String(detail) : desc))
    );
  }));
}

// ---------- Step 4: Suspend / reinstate / revoke ----------
function credentialStatus(c) {
  if (c.revoked) return 'Revoked';
  if (c.suspended) return 'Suspended';
  if (c.statusUnknown) return 'Status unknown';
  return 'Active';
}

async function loadCredentialsList(selectId) {
  const sel = $('manageCredId');
  try {
    const res = await fetch('/api/credentials');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    state.allCredentials = data.credentials || data.licences || [];
  } catch (err) {
    sel.replaceChildren(el('option', { value: '' }, `Could not load credentials: ${err.message}`));
    return;
  }
  const seenIds = new Set();
  const uniqueCreds = [];
  for (const c of state.allCredentials) {
    if (!c.credential_id || seenIds.has(c.credential_id)) continue;
    seenIds.add(c.credential_id);
    uniqueCreds.push(c);
  }
  state.allCredentials = uniqueCreds;

  const options = state.allCredentials.map((c) => {
    const shortId = c.credential_id.slice(-6);
    const opt = el('option', { value: c.credential_id },
      `${c.business_name || c.holder_label || 'Unknown'} · ${c.short_name || c.schema_name} (+${c.score_weight || 0}) · #${shortId} · ${credentialStatus(c)}`);
    if (c.revoked) opt.disabled = true;
    return opt;
  });

  const keep = selectId || state.manageWanted || sel.value;
  sel.replaceChildren(el('option', { value: '' }, options.length ? 'Choose a credential…' : 'No credentials issued yet'), ...options);
  if (keep && state.allCredentials.some((c) => c.credential_id === keep)) {
    sel.value = keep;
  } else if (state.allCredentials.length && !sel.value) {
    const firstActive = state.allCredentials.find((c) => !c.revoked) || state.allCredentials[0];
    if (firstActive) sel.value = firstActive.credential_id;
  }
  updateManageInfo();
}

function setManageCred(id, source) {
  state.manageSource = source;
  state.manageWanted = id;
  const sel = $('manageCredId');
  if ([...sel.options].some((o) => o.value === id)) {
    sel.value = id;
    updateManageInfo();
  } else {
    loadCredentialsList(id);
  }
}

function updateManageInfo() {
  const id = $('manageCredId').value;
  const c = (state.allCredentials || []).find((x) => x.credential_id === id);
  const info = $('manageCredInfo');
  if (!c) {
    info.className = 'holder-status';
    info.textContent = '';
    const fallbackHolder = $('walletHolder')?.value || $('holderDid')?.value;
    if (fallbackHolder) {
      const holderCreds = state.allCredentials.filter((x) => x.holder_did === fallbackHolder);
      renderTrustBanner($('revokeTrustBanner'), holderCreds, didLabelFor(fallbackHolder));
    } else {
      $('revokeTrustBanner').replaceChildren();
    }
    return;
  }
  info.className = `holder-status ${c.revoked ? 'bad' : c.suspended ? 'warn' : 'ok'}`;
  info.textContent = [
    `${credentialStatus(c)} · ${c.schema_name} (+${c.score_weight} pts)`,
    `holder ${c.holder_did}`,
    state.manageSource
  ].filter(Boolean).join(' · ');

  const holderCreds = state.allCredentials.filter((x) => x.holder_did === c.holder_did);
  renderTrustBanner($('revokeTrustBanner'), holderCreds, c.holder_label || didLabelFor(c.holder_did));
}

async function changeStatus(action) {
  const id = $('manageCredId').value.trim();
  if (!id) { toast('Choose a credential first'); return; }
  const selectedCred = state.allCredentials.find((x) => x.credential_id === id);
  if (action === 'revoke' && !confirm(`Revoke this credential permanently? This will deduct ${selectedCred?.score_weight || 0} points from the business Trust Score.`)) return;

  const box = $('statusResult');
  try {
    await callApi('revoke', `/api/${action}`,
      { method: 'POST', path: `/v1/credentials/${id}/${action}`, auth: true }, { credential_id: id });
    const msg = {
      suspend: 'Suspended. Verification will now fail the suspension check.',
      reinstate: 'Reinstated. Verification will pass again.',
      revoke: `Revoked permanently. Deducted ${selectedCred?.score_weight || 0} pts from the business's live Trust Score.`
    }[action];
    box.className = 'notice notice-success';
    box.textContent = msg;
    markDone('revoke');
    await loadCredentialsList(id);
    if ($('walletHolder').value === selectedCred?.holder_did) {
      loadWallet(id);
    }
    onHolderChange();
  } catch (err) {
    box.className = 'notice notice-error';
    box.textContent = `${action} failed: ${err.message}`;
  }
  box.hidden = false;
}

function reverify() {
  if (!state.lastPresentation) { toast('Create a presentation in step 2 first'); return; }
  handToVerifier();
  goTo('verify');
  verify();
}

// ---------- Wire up ----------
document.addEventListener('DOMContentLoaded', async () => {
  for (const btn of document.querySelectorAll('.step')) btn.addEventListener('click', () => goTo(btn.dataset.step));
  for (const btn of document.querySelectorAll('[data-goto]')) {
    btn.addEventListener('click', () => {
      if (btn.dataset.goto === 'verify') handToVerifier();
      goTo(btn.dataset.goto);
    });
  }
  for (const btn of document.querySelectorAll('[data-status]')) {
    btn.addEventListener('click', () => changeStatus(btn.dataset.status));
  }

  $('issueForm').addEventListener('submit', issueCredential);
  $('walletHolder').addEventListener('change', () => loadWallet());
  $('holderDid').addEventListener('change', onHolderChange);
  $('btnNewHolder').addEventListener('click', () => toggleNewCitizen(true));
  $('btnCancelHolder').addEventListener('click', () => toggleNewCitizen(false));
  $('btnCreateHolder').addEventListener('click', createHolder);
  $('newCitizenName').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); createHolder(); } });
  $('btnPresent').addEventListener('click', createPresentation);
  $('btnCopy').addEventListener('click', async () => {
    await navigator.clipboard.writeText($('presentationOutput').value);
    toast('Copied');
  });
  $('btnVerify').addEventListener('click', () => verify());
  $('btnReplay').addEventListener('click', () => verify({ nonceOverride: randomNonce() }));
  $('btnReverify').addEventListener('click', reverify);
  $('manageCredId').addEventListener('change', () => {
    state.manageSource = 'chosen by hand';
    state.manageWanted = $('manageCredId').value;
    updateManageInfo();
  });

  renderApiEmpty('issue', 'POST', '/v1/credentials');
  renderApiEmpty('share', 'POST', '/v1/presentations');
  renderApiEmpty('verify', 'POST', '/v1/verify');
  renderApiEmpty('revoke', 'POST', '/v1/credentials/{id}/revoke · suspend · reinstate');

  renderRequestPicker();
  renderDiscloseOptions();
  renderCredentialCard();
  goTo('issue', { scroll: false });
  await loadConfig();
  loadCredentialsList();
  await loadDids();
});
