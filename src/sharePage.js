function renderSharePage(shareId) {
  const safeId = JSON.stringify(shareId);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>StartSethu · Mobile Verifier</title>
  <link rel="stylesheet" href="/css/style.css">
</head>
<body>
  <header class="topbar" style="top:12px;">
    <div class="wrap">
      <div class="nav-shell">
        <a class="brand" href="/">
          <span class="brand-emblem" aria-hidden="true">
            <svg viewBox="0 0 36 36" width="24" height="24" fill="none">
              <circle cx="14.5" cy="18" r="7.5" stroke="#22D3EE" stroke-width="2.6"/>
              <circle cx="21.5" cy="18" r="7.5" stroke="#818CF8" stroke-width="2.6"/>
            </svg>
          </span>
          <span>
            <span class="brand-name">StartSethu · Verifier</span>
            <span class="brand-sub">Shared business presentation verification</span>
          </span>
        </a>
        <a class="nav-cta" href="/">Open full demo</a>
      </div>
    </div>
  </header>
  <main class="wrap" style="padding-top:24px;padding-bottom:48px;">
    <div id="statusMsg" class="holder-status">Loading presentation…</div>
    <div id="result" hidden>
      <div class="verdict" id="verdict">
        <div class="verdict-mark" id="verdictMark">…</div>
        <div>
          <div class="verdict-title" id="verdictTitle">Checking…</div>
          <div class="verdict-sub mono" id="verdictSub"></div>
        </div>
      </div>
      <div class="card" style="margin-top:16px;">
        <span class="label">Verified claims received</span>
        <dl class="kv" id="claims"></dl>
      </div>
      <div id="proofBox" style="margin-top:16px;"></div>
    </div>
  </main>
  <script src="/js/proof.js"></script>
  <script>
    (async () => {
      const id = ${safeId};
      const status = document.getElementById('statusMsg');
      try {
        const shareRes = await fetch('/api/share/' + encodeURIComponent(id));
        const share = await shareRes.json();
        if (!shareRes.ok) throw new Error(share.error || 'Presentation not found');
        const vRes = await fetch('/api/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ credential: share.presentation, audience: share.audience, nonce: share.nonce })
        });
        const report = await vRes.json();
        status.hidden = true;
        document.getElementById('result').hidden = false;
        const v = document.getElementById('verdict');
        v.className = 'verdict ' + (report.valid ? 'pass' : 'fail');
        document.getElementById('verdictMark').textContent = report.valid ? '✓' : '✕';
        document.getElementById('verdictTitle').textContent = report.valid
          ? 'Valid credential · ' + (report.score_weight || 0) + ' Trust Score pts'
          : 'Not valid';
        document.getElementById('verdictSub').textContent = 'Issuer ' + (report.issuer || '—') + ' · Holder ' + (report.holder || '—');
        const dl = document.getElementById('claims');
        const entries = Object.entries(report.claims || {}).filter(([k]) => k !== 'id');
        dl.replaceChildren(...(entries.length ? entries.flatMap(([k, val]) => {
          const dt = document.createElement('dt'); dt.textContent = k.replace(/_/g, ' ');
          const dd = document.createElement('dd'); dd.textContent = String(val);
          return [dt, dd];
        }) : []));
        window.loadProof(document.getElementById('proofBox'), share.presentation, report.holder);
      } catch (err) {
        status.className = 'holder-status bad';
        status.textContent = err.message;
      }
    })();
  </script>
</body>
</html>`;
}

module.exports = { renderSharePage };
