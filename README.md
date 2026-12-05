# StartSethu — Startup & MSME Business Trust Bridge

Verifiable business credentials on **Sethu Protocol** with a **50 / 30 / 20 Business Trust Score** (`GST +50`, `Udyam +30`, `DPIIT +20`) and SD-JWT selective disclosure across a 4-step workflow (`Issue → Share → Verify → Revoke`).

## Project Structure

- `server.js` — Node.js HTTP entry point, `/healthz`, and static server for `public/`
- `src/config.js` — Environment configuration loader (`.env`)
- `src/sethuClient.js` — Rate-limit-friendly Sethu API client with TTL caches & W3C BitstringStatusList decoding
- `src/routes.js` — `/api/*` proxy routes (including `StartSethuTrustBundle` multi-credential presentations)
- `src/sharePage.js` — Mobile QR verifier view (`/share/:id`)
- `public/` — Static frontend (`index.html`, `css/style.css`, `js/app.js`, `js/proof.js`, `js/qrcode.min.js`, `assets/bg-grid.jpg`)

## Local Development

1. Copy `.env.example` to `.env` and set `SETHU_API_KEY` (and your Sethu DIDs/schemas).
2. Start the server (zero external npm dependencies required, Node >= 20):
   ```bash
   npm start
   ```
3. Open `http://127.0.0.1:3000`.

## Deploy on Render

This repository includes [`render.yaml`](render.yaml) for direct Render Blueprint or Web Service deployment:

1. Connect `https://github.com/wi-fighters-club-IITM-SETU/Hackathon.git` in Render (**New + → Blueprint** or **Web Service**).
2. If using **Web Service** manually:
   - **Runtime**: `Node`
   - **Build Command**: `npm install --omit=dev` (or leave empty)
   - **Start Command**: `npm start`
   - **Health Check Path**: `/healthz`
3. Set `SETHU_API_KEY` (and any custom env overrides from `.env.example`) in Render's **Environment** settings.
