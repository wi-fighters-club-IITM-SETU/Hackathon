const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const config = require('./src/config');
const { handleApi, sendJson, originOf } = require('./src/routes');
const { renderSharePage } = require('./src/sharePage');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml'
};

function servePublicFile(res, reqPath) {
  const safePath = reqPath === '/' ? '/index.html' : reqPath;
  const resolved = path.resolve(config.PUBLIC_DIR, `.${safePath}`);
  if (!resolved.startsWith(config.PUBLIC_DIR + path.sep) && resolved !== path.join(config.PUBLIC_DIR, 'index.html')) {
    return false;
  }
  if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) return false;
  const ext = path.extname(resolved).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  res.end(fs.readFileSync(resolved));
  return true;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, originOf(req));
    const { pathname, searchParams } = url;

    if (req.method === 'GET' && pathname === '/healthz') {
      return sendJson(res, 200, { ok: true });
    }
    if (pathname.startsWith('/api/')) {
      return await handleApi(req, res, pathname, searchParams);
    }
    if (req.method === 'GET' && pathname.startsWith('/share/')) {
      const shareId = decodeURIComponent(pathname.slice('/share/'.length));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(renderSharePage(shareId));
    }
    if (req.method === 'GET' && servePublicFile(res, pathname)) {
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  } catch (err) {
    sendJson(res, 500, { error: err.message || 'Internal server error' });
  }
});

server.listen(config.PORT, config.HOST, () => {
  console.log(`StartSethu connected to ${config.SETHU_API_URL} · running at http://${config.HOST}:${config.PORT}`);
});
