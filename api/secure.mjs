// Reference remote Secure Code endpoint for Pytml 2.7.2 (<py secure="/api/secure">).
// Keeps secret logic, keys, grading answers, and pricing rules off the browser while
// exchanging JSON values cleanly with client-side Python.

const SECRET_PROMOS = {
  PYTML27: { discount: 27, label: 'Pytml 2.7 Launch' },
  NODEAR: { discount: 15, label: 'Community Member' },
  VIP50: { discount: 50, label: 'VIP Access' }
};

const ANSWER_KEY = {
  q1: 'pytml',
  q2: 'webassembly',
  q3: 'secure'
};

export default async function handler(req, res) {
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization'
  };

  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors);
    return res.end();
  }

  const send = (status, payload) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff', ...cors });
    res.end(JSON.stringify(payload));
  };

  if (req.method === 'GET') {
    return send(200, {
      ok: true,
      data: {
        mode: 'remote-secure',
        version: '2.7.2',
        serverTime: new Date().toISOString(),
        actions: ['verify_promo', 'grade', 'quote', 'echo']
      }
    });
  }

  if (req.method !== 'POST') {
    return send(405, { ok: false, error: 'Method not allowed' });
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const action = String(body.action || 'echo');
  const data = body.data && typeof body.data === 'object' ? body.data : { value: body.data };

  if (action === 'verify_promo') {
    const code = String(data.code || '').trim().toUpperCase();
    const match = Object.hasOwn(SECRET_PROMOS, code) ? SECRET_PROMOS[code] : null;
    if (!match) {
      return send(200, { ok: true, result: { valid: false, discount: 0, message: 'Invalid promo code' } });
    }
    return send(200, {
      ok: true,
      result: { valid: true, discount: match.discount, message: `${match.label}: ${match.discount}% off applied` }
    });
  }

  if (action === 'grade') {
    const answers = data.answers && typeof data.answers === 'object' ? data.answers : data;
    let score = 0;
    const total = Object.keys(ANSWER_KEY).length;
    for (const [k, expected] of Object.entries(ANSWER_KEY)) {
      if (String(answers[k] || '').trim().toLowerCase() === expected) score += 1;
    }
    return send(200, {
      ok: true,
      result: { score, total, passed: score >= 2 }
    });
  }

  if (action === 'quote') {
    const rawUnits = Number(data.units);
    const units = Number.isFinite(rawUnits) ? Math.min(1_000_000, Math.max(1, Math.floor(rawUnits))) : 1;
    const basePrice = 20;
    const tierDiscount = units >= 10 ? 0.2 : units >= 5 ? 0.1 : 0;
    const subtotal = units * basePrice;
    const total = Number((subtotal * (1 - tierDiscount)).toFixed(2));
    return send(200, {
      ok: true,
      result: { units, subtotal, discountPercent: Math.round(tierDiscount * 100), total }
    });
  }

  return send(200, {
    ok: true,
    result: { action, received: data, processedAt: new Date().toISOString() }
  });
}
