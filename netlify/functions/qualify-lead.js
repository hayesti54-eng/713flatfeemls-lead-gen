// qualify-lead.js
// Receives Typebot webhook → updates Airtable lead record with qualification data
// Typebot sends: email + answers collected during the chat flow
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

// Find an existing Airtable record by email
async function findRecordByEmail(email) {
  const formula = encodeURIComponent(`{Email}="${email.toLowerCase()}"`);
  const url = `https://api.airtable.com/v0/${AIRTABLE_BASE_ID}/${AIRTABLE_TABLE_ID}?filterByFormula=${formula}&maxRecords=1`;

  const res = await fetch(url, {
    headers: { 'Authorization': `Bearer ${AIRTABLE_TOKEN}` },
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Airtable search ${res.status}: ${text}`);
  }

  const data = await res.json();
  return data.records?.[0] || null;
}

// Update an existing Airtable record
async function updateAirtableRecord(recordId, fields) {
  const url = `https://api.airtable.com/v0/${AIRTABLE_BASE_ID}/${AIRTABLE_TABLE_ID}/${recordId}`;
  const res = await fetch(url, {
    method: 'PATCH',
    headers: {
      'Authorization': `Bearer ${AIRTABLE_TOKEN}`,
      'Content-Type':  'application/json',
    },
    body: JSON.stringify({ fields }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Airtable update ${res.status}: ${text}`);
  }
  return res.json();
}

// Create a new Airtable record (fallback if no existing record found)
async function createAirtableRecord(fields) {
  const url = `https://api.airtable.com/v0/${AIRTABLE_BASE_ID}/${AIRTABLE_TABLE_ID}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${AIRTABLE_TOKEN}`,
      'Content-Type':  'application/json',
    },
    body: JSON.stringify({ fields }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Airtable create ${res.status}: ${text}`);
  }
  return res.json();
}

// Move contact to different Brevo list
async function updateBrevoList(email, fromListId, toListId) {
  // Remove from old list
  await fetch(`https://api.brevo.com/v3/contacts/lists/${fromListId}/contacts/remove`, {
    method: 'POST',
    headers: { 'api-key': BREVO_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ emails: [email] }),
  });

  // Add to new list
  const res = await fetch(`https://api.brevo.com/v3/contacts/lists/${toListId}/contacts/add`, {
    method: 'POST',
    headers: { 'api-key': BREVO_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ emails: [email] }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Brevo list update ${res.status}: ${text}`);
  }
  return res.json();
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: CORS_HEADERS, body: '' };
  }

  if (event.httpMethod !== 'POST') {
    return respond(405, { error: 'Method not allowed' });
  }

  // ── Parse Typebot webhook payload ────────────────────────────
  // Typebot sends answers as: { results: { variables: { email, name, phone, ... } } }
  // or flat: { email, name, phone, stage, budget, timeline, neighborhood, notes }
  let payload;
  try {
    payload = JSON.parse(event.body || '{}');
  } catch {
    return respond(400, { error: 'Invalid JSON body' });
  }

  // Support both Typebot's native format and flat format
  const vars = payload?.results?.variables || payload?.variables || payload;

  const email        = vars.email || vars.Email || '';
  const name         = vars.name  || vars.Name  || '';
  const phone        = vars.phone || vars.Phone || '';
  const stage        = vars.stage || vars.Stage || 'browsing';
  const budget       = vars.budget       || '';
  const timeline     = vars.timeline     || '';
  const neighborhood = vars.neighborhood || '';
  const notes        = vars.notes        || vars.message || '';
  const qualified    = vars.qualified === true || vars.qualified === 'true';

  if (!email) {
    return respond(400, { error: 'Email is required to qualify lead' });
  }

  const leadStage = (stage === 'ready' || stage === 'Ready to Buy')
    ? 'Ready to Buy'
    : 'Browsing';

  const errors = [];
  let recordId = null;

  // ── Upsert Airtable record ───────────────────────────────────
  try {
    const existing = await findRecordByEmail(email.toLowerCase());

    const fields = {
      ...(name         && { Name:         name }),
      ...(phone        && { Phone:        phone }),
      ...(budget       && { Budget:       budget }),
      ...(timeline     && { Timeline:     timeline }),
      ...(neighborhood && { Neighborhood: neighborhood }),
      ...(notes        && { Notes:        notes }),
      Stage:     leadStage,
      Qualified: qualified,
    };

    if (existing) {
      const updated = await updateAirtableRecord(existing.id, fields);
      recordId = updated.id;
    } else {
      const created = await createAirtableRecord({ ...fields, Email: email.toLowerCase() });
      recordId = created.id;
    }
  } catch (err) {
    console.error('[Airtable qualify]', err.message);
    errors.push('Airtable: ' + err.message);
  }

  // ── Update Brevo list if stage upgraded to Ready to Buy ──────
  if (leadStage === 'Ready to Buy') {
    try {
      await updateBrevoList(
        email.toLowerCase(),
        BREVO_LIST_BROWSING,
        BREVO_LIST_READY_TO_BUY
      );
    } catch (err) {
      console.error('[Brevo qualify]', err.message);
      errors.push('Brevo: ' + err.message);
    }
  }

  return respond(200, {
    success: true,
    message: 'Lead qualified',
    recordId,
    errors: errors.length ? errors : undefined,
  });
};
