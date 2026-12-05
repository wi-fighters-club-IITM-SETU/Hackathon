// Renders the "On-chain proof" card used by the desktop verifier and the phone page.
// All data comes from /api/proof, which reads only Sethu's public endpoints.
(function () {
  function node(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function short(v, head = 10, tail = 6) {
    if (!v) return '—';
    return v.length > head + tail + 1 ? `${v.slice(0, head)}…${v.slice(-tail)}` : v;
  }

  function when(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    // Shown in Indian Standard Time; the chain itself stores UTC.
    return d.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: true
    }) + ' IST';
  }

  function row({ label, value, sub, url, tone }) {
    const r = node('div', `proof-row${tone ? ' ' + tone : ''}`);
    r.append(node('div', 'proof-label', label));
    const body = node('div', 'proof-body');
    body.append(node('div', 'proof-value mono', value));
    if (sub) body.append(node('div', 'proof-sub', sub));
    r.append(body);
    if (url) {
      const a = node('a', 'proof-link', 'Open ↗');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener';
      a.title = url;
      r.append(a);
    } else {
      r.append(node('span'));
    }
    return r;
  }

  function didRow(label, d, signedWithKey) {
    if (!d) return null;
    if (!d.found) return row({ label, value: d.did, sub: `Not found on chain (${d.error})`, url: d.url, tone: 'bad' });
    const parts = [`On chain since ${when(d.created)}`, `version ${short(d.versionId, 8, 4)}`];
    if (d.deactivated) parts.push('DEACTIVATED');
    if (signedWithKey && d.keyId === signedWithKey) parts.push('signing key matches');
    return row({ label, value: d.did, sub: parts.join(' · '), url: d.url, tone: d.deactivated ? 'bad' : 'good' });
  }

  function statusRow(s) {
    const name = s.purpose === 'suspension' ? 'Suspension' : 'Revocation';
    if (s.error) return row({ label: `${name} bit`, value: `#${s.index}`, sub: s.error, url: s.url, tone: 'bad' });
    const set = s.bit === 1;
    const meaning = s.purpose === 'suspension'
      ? (set ? 'suspended' : 'not suspended')
      : (set ? 'revoked' : 'not revoked');
    return row({
      label: `${name} bit`,
      value: `#${s.index} = ${s.bit}`,
      sub: `${meaning} · list ${short(s.url.split('/').pop(), 9, 4)} built from chain ${when(s.builtAt)}`,
      url: s.url,
      tone: set ? 'bad' : 'good'
    });
  }

  window.renderProof = function (container, proof) {
    const card = node('div', 'card proof');
    const head = node('div', 'row-between');
    head.append(node('span', 'label', 'On-chain proof'), node('span', 'muted small', 'Public Sethu endpoints · no API key'));
    card.append(head);
    card.append(node('p', 'proof-intro',
      'Read live from the Sethu chain. Open any link on your own device to check it yourself.'));

    const rows = [
      didRow('Issuer DID', proof.issuer, proof.signedWithKey),
      didRow('Holder DID', proof.holder),
      proof.schema ? row({ label: 'Schema', value: proof.schema.id, sub: 'Registered schema document', url: proof.schema.url, tone: 'good' }) : null,
      ...(proof.status || []).map(statusRow),
      row({ label: 'Credential', value: proof.credentialId || '—', sub: proof.issuedAt ? `Issued ${when(proof.issuedAt)}` : '' })
    ].filter(Boolean);
    card.append(...rows);
    container.replaceChildren(card);
  };

  window.loadProof = async function (container, credential, holder) {
    container.replaceChildren(node('p', 'muted small', 'Reading proof from the Sethu chain…'));
    try {
      const res = await fetch('/api/proof', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential, holder })
      });
      if (!(res.headers.get('content-type') || '').includes('json')) {
        throw new Error('the demo server is out of date. Stop it (Ctrl + C) and run npm start again');
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      window.renderProof(container, data);
    } catch (err) {
      container.replaceChildren(node('p', 'muted small', `Could not load on-chain proof: ${err.message}`));
    }
  };
})();
