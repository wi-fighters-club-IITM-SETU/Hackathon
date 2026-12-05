const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (!(key in process.env)) process.env[key] = val;
  }
}

loadEnvFile(path.join(ROOT, '.env'));

function requiredEnv(name) {
  const val = (process.env[name] || '').trim();
  if (!val) throw new Error(`Missing required environment variable: ${name}`);
  return val;
}

const SETHU_API_URL = requiredEnv('SETHU_API_URL').replace(/\/+$/, '');
const SETHU_API_KEY = requiredEnv('SETHU_API_KEY');
const SCHEMA_GST = requiredEnv('SCHEMA_GST');
const SCHEMA_UDYAM = requiredEnv('SCHEMA_UDYAM');
const SCHEMA_DPIIT = requiredEnv('SCHEMA_DPIIT');
const DID_GST = requiredEnv('DID_GST');
const DID_UDYAM = requiredEnv('DID_UDYAM');
const DID_DPIIT = requiredEnv('DID_DPIIT');

const SCHEMAS_CONFIG = [
  {
    id: SCHEMA_GST,
    key: 'gst',
    name: 'GST Certificate',
    shortName: 'GST',
    weight: Number(process.env.SCORE_GST) || 50,
    issuerDid: DID_GST,
    issuerName: 'GST Authority',
    summary: 'Tax registration & jurisdiction compliance',
    nameKey: 'legal_name',
    idKey: 'gstin'
  },
  {
    id: SCHEMA_UDYAM,
    key: 'udyam',
    name: 'Udyam Registration',
    shortName: 'Udyam',
    weight: Number(process.env.SCORE_UDYAM) || 30,
    issuerDid: DID_UDYAM,
    issuerName: 'Udyam MSME',
    summary: 'Official MSME classification & NIC code',
    nameKey: 'enterprise_name',
    idKey: 'udyam_number'
  },
  {
    id: SCHEMA_DPIIT,
    key: 'dpiit',
    name: 'DPIIT Recognition',
    shortName: 'DPIIT',
    weight: Number(process.env.SCORE_DPIIT) || 20,
    issuerDid: DID_DPIIT,
    issuerName: 'DPIIT Startup',
    summary: 'Startup India recognition & sector validity',
    nameKey: 'entity_name',
    idKey: 'recognition_number'
  }
];

const SCHEMA_META = Object.fromEntries(SCHEMAS_CONFIG.map((s) => [s.id, s]));

module.exports = {
  ROOT,
  PUBLIC_DIR: path.join(ROOT, 'public'),
  PORT: Number(process.env.PORT) || 3000,
  HOST: process.env.HOST || '0.0.0.0',
  NODE_ENV: process.env.NODE_ENV || 'development',
  LOG_LEVEL: process.env.LOG_LEVEL || 'info',
  SETHU_API_URL,
  SETHU_API_KEY,
  SETHU_TIMEOUT_MS: Number(process.env.SETHU_TIMEOUT_MS) || 12000,
  NONCE_TTL_SECONDS: Number(process.env.NONCE_TTL_SECONDS) || 300,
  DEFAULT_AUDIENCE_SBI: process.env.VERIFIER_AUDIENCE_SBI || 'sbi-loan-desk',
  DEFAULT_SCHEMA_ID: SCHEMA_GST,
  DEFAULT_ISSUER_DID: DID_GST,
  DEFAULT_HOLDER_DID: process.env.DID_GREENLEAF || '',
  SCHEMAS_CONFIG,
  SCHEMA_META
};
