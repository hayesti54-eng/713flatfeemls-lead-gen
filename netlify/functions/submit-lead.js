// submit-lead.js
// Receives lead form POST → validates → saves to Airtable → adds to Brevo list
// Node 18+ native fetch (no external deps)

const AIRTABLE_TOKEN    = process.env.AIRTABLE_TOKEN;
const AIRTABLE_BASE_ID  = process.env.AIRTABLE_BASE_ID;
const AIRTABLE_TABLE_ID = process.env.AIRTABLE_TABLE_ID;
const BREVO_API_KEY     = process.env.BREVO_API_KEY;
const BREVO_LIST_BROWSING     = parseInt(process.env.BREVO_LIST_BROWSING, 10);
const BREVO_LIST_READY_TO_BUY = parseInt(process.env.BREVO_LIST_READY_TO_BUY, 10);

const CORS_HEADERS = {
  'Access-Control-Allow-Origin':  '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json',
};

function respond(statusCode, body) {
  return { statusCode, headers: CORS_HEADERS, body: JSON.stringify(body) };
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isValidPhone(phone) {
  return /^\+?[\d\s\-().]{7,20}$/.test(phone);
}

async function saveToAirtable(fields) {
  const url = `https://api.airtable.com/v0/${AIRTABLE_BASE_ID}/${AIRTABLE_TABLE_ID}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${AIRTABLE_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Airtable ${res.status}: ${text}`);
  }
  return res.json();
}

async function addToBrevo(email, firstName, lastName, phone, address, listId) {
  const res = await fetch('https://api.brevo.com/v3/contacts', {
    method: 'POST',
    headers: {
      'api-key': BREVO_API_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      email,
      attributes: {
        FIRSTNAME: firstName,
        LASTNAME:  lastName,
        SMS:       phone,
        ADDRESS:   address || '',
      },
      listIds: [listId],
      updateEnabled: true,
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Brevo ${res.status}: ${text}`);
  }
  return res.json();
}

exports.handler = async (event) => {
  // Preflight
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: CORS_HEADERS, body: '' };
  }

  if (event.httpMethod !== 'POST') {
    return respond(405, { error: 'Method not allowed' });
  }

  // ── Parse body ──────────────────────────────────────────────
  let data;
  try {
    data = JSON.parse(event.body || '{}');
  } catch {
    return respond(400, { error: 'Invalid JSON body' });
  }

  const { name = '', email = '', phone = '', address = '', stage = 'browsing' } = data;

  // ── Validate ─────────────────────────────────────────────────
  const errors = [];
  if (!name.trim())              errors.push('Name is required');
  if (!email.trim())             errors.push('Email is required');
  else if (!isValidEmail(email)) errors.push('Invalid email address');
  if (!phone.trim())             errors.push('Phone number is required');
  else if (!isValidPhone(phone)) errors.push('Invalid phone number');

  if (errors.length) {
    return respond(400, { error: errors.join('. ') });
  }

  const leadStage   = stage === 'ready' ? 'Ready to Buy' : 'Browsing';
  const brevoListId = stage === 'ready' ? BREVO_LIST_READY_TO_BUY : BREVO_LIST_BROWSING;
  const nameParts   = name.trim().split(' ');
  const firstName   = nameParts[0];
  const lastName    = nameParts.slice(1).join(' ') || '';
  const source      = event.headers['referer'] || 'Direct';

  const results = { airtable: null, brevo: null, errors: [] };

  // ── Save to Airtable ─────────────────────────────────────────
  try {
    results.airtable = await saveToAirtable({
      Name:      name.trim(),
      Email:     email.trim().toLowerCase(),
      Phone:     phone.trim(),
      Address:   address.trim(),
      Stage:     leadStage,
      Source:    source,
      Qualified: false,
    });
  } catch (err) {
    console.error('[Airtable]', err.message);
    results.errors.push('Airtable: ' + err.message);
  }

  // ── Add to Brevo ─────────────────────────────────────────────
  try {
    results.brevo = await addToBrevo(
      email.trim().toLowerCase(),
      firstName,
      lastName,
      phone.trim(),
      address.trim(),
      brevoListId
    );
  } catch (err) {
    console.error('[Brevo]', err.message);
    results.errors.push('Brevo: ' + err.message);
  }

  // If both failed, return 500
  if (!results.airtable && !results.brevo) {
    return respond(500, {
      error: 'Lead capture failed. Please try again.',
      details: results.errors,
    });
  }

  return respond(200, {
    success: true,
    message: 'Lead captured successfully',
    recordId: results.airtable?.id || null,
  });
};
