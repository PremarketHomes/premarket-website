import { adminDb } from '../../firebase/adminApp';
import { FieldValue } from 'firebase-admin/firestore';
import { ZERO_GST_TAX_TYPE } from './xeroTaxTypes';
import { buildItemPaymentUpdate } from './xeroInvoiceState';

// ═══════════════════════════════════════════════════════════════════════════
// XERO API: Token management
// ═══════════════════════════════════════════════════════════════════════════

const XERO_TOKEN_URL = 'https://identity.xero.com/connect/token';
const XERO_API_BASE = 'https://api.xero.com/api.xro/2.0';

export async function getXeroTokens() {
  const doc = await adminDb.collection('settings').doc('xeroTokens').get();
  if (!doc.exists) return null;
  return doc.data();
}

export async function saveXeroTokens(tokens) {
  await adminDb.collection('settings').doc('xeroTokens').set({
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expires_at: Date.now() + (tokens.expires_in || 1800) * 1000,
    tenant_id: tokens.tenant_id || tokens.tenantId || null,
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
}

// ── One shared, serialised token refresh ──────────────────────────────────────
// Xero ROTATES the refresh token on every refresh: the old one stops working once used. Two
// refreshes running at the same time (the 5pm sync, an admin's Sync click and a send, or two
// serverless instances) would each spend the same refresh token, and the loser's failure can
// leave Premarket disconnected. So every refresh in the app goes through getValidAccessToken():
//   - inside one instance, concurrent callers share ONE in-flight refresh (inflightRefresh);
//   - across instances, a short lease on settings/xeroTokens (claimed in a transaction) lets only
//     one refresh call reach Xero; everyone else waits for the new token and uses it.
// A 401 on a token that another request has already replaced reuses the replacement rather than
// refreshing again. Tokens never appear in errors, logs or return values shown to users.
const REFRESH_LEASE_MS = 20000;
const REFRESH_WAIT_MS = 15000;
const REFRESH_POLL_MS = 250;
const REFRESH_TIMEOUT_MS = 10000;
const tokensRef = () => adminDb.collection('settings').doc('xeroTokens');
const tokenIsFresh = (t) => !!(t?.access_token && t.expires_at && Date.now() < t.expires_at - 60000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let inflightRefresh = null;

async function requestTokenRefresh(refreshToken) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), REFRESH_TIMEOUT_MS) : null;
  try {
    const res = await fetch(XERO_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: process.env.XERO_CLIENT_ID,
        client_secret: process.env.XERO_CLIENT_SECRET,
      }),
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!res.ok) {
      // Xero answers e.g. {"error":"invalid_grant"}: report only that code, never the request.
      let code = '';
      try { code = (await res.json())?.error || ''; } catch { /* no body */ }
      const err = new Error(`Xero token refresh failed (${res.status}${code ? `: ${code}` : ''})`);
      err.xeroAuthFailure = true;
      throw err;
    }
    return res.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function releaseRefreshLease(leaseId) {
  try {
    await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(tokensRef());
      if (snap.exists && snap.data()?.refreshLease?.id === leaseId) tx.update(tokensRef(), { refreshLease: null });
    });
  } catch (err) {
    console.error('Could not release the Xero refresh lease (it expires on its own):', err?.message);
  }
}

async function waitForOtherRefresh(staleAccessToken, attempt) {
  const deadline = Date.now() + REFRESH_WAIT_MS;
  while (Date.now() < deadline) {
    await sleep(REFRESH_POLL_MS);
    const t = await getXeroTokens();
    if (!t?.refresh_token) throw new Error('Xero not connected');
    if (t.access_token !== staleAccessToken && tokenIsFresh(t)) return t;
    // The other refresh gave up (its lease is gone) without producing a token: try once ourselves.
    if (!t.refreshLease || t.refreshLease.until <= Date.now()) {
      if (attempt < 1) return refreshUnderLease(staleAccessToken, true, attempt + 1);
      break;
    }
  }
  throw new Error('Xero token refresh is already in progress elsewhere; try again shortly');
}

async function refreshUnderLease(staleAccessToken, force, attempt = 0) {
  const leaseId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const claim = await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(tokensRef());
    const t = snap.exists ? snap.data() : null;
    if (!t?.refresh_token) return { notConnected: true };
    // Someone refreshed since this caller looked: use theirs.
    if (tokenIsFresh(t) && (!force || t.access_token !== staleAccessToken)) return { tokens: t };
    if (t.refreshLease && t.refreshLease.until > Date.now()) return { busy: true };
    tx.update(tokensRef(), { refreshLease: { id: leaseId, until: Date.now() + REFRESH_LEASE_MS } });
    return { claimed: true, tokens: t };
  });
  if (claim.notConnected) throw new Error('Xero not connected');
  if (claim.busy) return waitForOtherRefresh(staleAccessToken, attempt);
  if (!claim.claimed) return claim.tokens;

  // This caller holds the lease: exactly one refresh request goes to Xero.
  let fresh;
  try {
    fresh = await requestTokenRefresh(claim.tokens.refresh_token);
  } catch (err) {
    await releaseRefreshLease(leaseId);
    throw err;
  }
  const saved = {
    access_token: fresh.access_token,
    refresh_token: fresh.refresh_token,
    expires_at: Date.now() + (fresh.expires_in || 1800) * 1000,
    tenant_id: claim.tokens.tenant_id || null,
  };
  // The rotated refresh token MUST be stored even if this lease ran long: the old one is spent.
  await adminDb.runTransaction(async (tx) => {
    await tx.get(tokensRef());
    tx.set(tokensRef(), { ...saved, refreshLease: null, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  });
  return { ...claim.tokens, ...saved, refreshLease: null };
}

/**
 * A usable access token (plus tenant) for a Xero API call, refreshing only when needed and only
 * once at a time (see above). Every Xero request in the app gets its token here.
 *   forceRefresh + staleAccessToken: after a 401 on `staleAccessToken`. If another request has
 *   already replaced it, the replacement is returned without refreshing again.
 */
export async function getValidAccessToken({ forceRefresh = false, staleAccessToken = null } = {}) {
  const tokens = await getXeroTokens();
  if (!tokens?.access_token) throw new Error('Xero not connected');
  if (!forceRefresh && tokenIsFresh(tokens)) return tokens;
  if (forceRefresh && staleAccessToken && tokens.access_token !== staleAccessToken && tokenIsFresh(tokens)) return tokens;
  if (!tokens.refresh_token) throw new Error('No Xero refresh token available');
  if (!inflightRefresh) {
    inflightRefresh = refreshUnderLease(staleAccessToken || tokens.access_token, forceRefresh)
      .finally(() => { inflightRefresh = null; });
  }
  return inflightRefresh;
}

/** Kept for existing callers: a forced refresh through the same serialised mechanism. */
export async function refreshXeroTokens() {
  return getValidAccessToken({ forceRefresh: true });
}

export async function isXeroConnected() {
  const tokens = await getXeroTokens();
  if (!tokens?.access_token) return false;
  if (!tokens.expires_at) return false;
  // Connected if we have tokens (even if expired, we can refresh)
  return !!tokens.refresh_token;
}

const XERO_CONNECTIONS_URL = 'https://api.xero.com/connections';

/**
 * The previous "Disconnect" button only rewrote an unrelated settings
 * field and reloaded the page — it never actually touched
 * settings/xeroTokens, so Xero stayed connected underneath regardless
 * of what the UI showed. This is the real thing: best-effort revokes
 * our app's authorisation at Xero's end (DELETE /connections/{id} —
 * so "Premarket" also disappears from the org's own Connected Apps
 * list, not just from our side), then ALWAYS deletes the local
 * settings/xeroTokens doc regardless of whether the remote revoke
 * succeeded — a network hiccup calling Xero must never leave this
 * stuck "still connected" locally when the actual goal is "Premarket
 * can no longer use this token." Touches nothing else: no
 * propertyCharges, no invoiceRuns, no billing settings, and makes no
 * call that could create or send an invoice.
 */
export async function disconnectXero() {
  const tokens = await getXeroTokens();
  if (!tokens?.access_token) {
    return { wasConnected: false, revokedAtXero: false };
  }

  let revokedAtXero = false;
  try {
    const connRes = await fetch(XERO_CONNECTIONS_URL, {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
    if (connRes.ok) {
      const connections = await connRes.json();
      const connection = connections.find((c) => c.tenantId === tokens.tenant_id) || connections[0];
      if (connection?.id) {
        const delRes = await fetch(`${XERO_CONNECTIONS_URL}/${connection.id}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${tokens.access_token}` },
        });
        revokedAtXero = delRes.ok;
      }
    }
  } catch (err) {
    // Best-effort — an expired token or network issue here must never
    // block clearing our own local copy below.
    console.error('Xero connection revocation failed (clearing local tokens regardless):', err);
  }

  await adminDb.collection('settings').doc('xeroTokens').delete();

  return { wasConnected: true, revokedAtXero };
}

// ═══════════════════════════════════════════════════════════════════════════
// XERO API: HTTP helper with auto-refresh
// ═══════════════════════════════════════════════════════════════════════════

// `responseType` 'buffer' returns the raw bytes (a Node Buffer) instead of parsed JSON —
// used only for an invoice PDF (getInvoicePdf, with an Accept: application/pdf header).
export async function makeXeroRequest(method, path, body = null, retry = true, extraHeaders = {}, responseType = 'json') {
  // The one shared, serialised refresh (getValidAccessToken) — never a refresh of its own.
  const tokens = await getValidAccessToken();

  const url = path.startsWith('http') ? path : `${XERO_API_BASE}${path}`;
  const headers = {
    Authorization: `Bearer ${tokens.access_token}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
    // Empty unless a caller passes one — createInvoice's own
    // idempotencyKey param is the real caller (see
    // runs/[runId]/send/route.js), which lets an operation survive a
    // retry/double-click without creating a duplicate, without this
    // function needing to know anything about why.
    ...extraHeaders,
  };
  if (tokens.tenant_id) {
    headers['Xero-tenant-id'] = tokens.tenant_id;
  }

  const res = await fetch(url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : null,
  });

  // Retry once on 401 — extraHeaders carried through, so a caller's
  // idempotency key survives this retry too, rather than the retried
  // request silently losing its dedup protection.
  if (res.status === 401 && retry) {
    // If another request already replaced this token, that replacement is used (no second refresh).
    await getValidAccessToken({ forceRefresh: true, staleAccessToken: tokens.access_token });
    return makeXeroRequest(method, path, body, false, extraHeaders, responseType);
  }

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Xero API ${method} ${path} failed (${res.status}): ${errText}`);
  }

  if (responseType === 'buffer') return Buffer.from(await res.arrayBuffer());
  return parseXeroBody(res);
}

// Some Xero endpoints answer SUCCESS with an empty body. POST /Invoices/{id}/Email returns
// 204 No Content once Xero has accepted the email. Parsing that as JSON threw "Unexpected end
// of JSON input" AFTER Xero had accepted the email, so a delivered invoice was recorded as an
// email failure (HPH INV-0003, 23 Nov 2026). An empty success body is returned as null.
async function parseXeroBody(res) {
  if (res.status === 204 || res.status === 205) return null;
  if (typeof res.text !== 'function') return res.json(); // minimal fetch stand-ins without text()
  const text = await res.text();
  return text.trim() ? JSON.parse(text) : null;
}

// ═══════════════════════════════════════════════════════════════════════════
// XERO API: Contacts
// ═══════════════════════════════════════════════════════════════════════════

// NOTE: the contact name goes into a URL query string, so it is URL-encoded. Unencoded, a name
// containing '&' (e.g. "Evolve Sales & Management") was cut off at the ampersand, Xero searched for a
// DIFFERENT name, found nothing, and a duplicate contact would be created on every run.
export async function findOrCreateContact({ name, email, firstName, lastName, taxNumber, address }) {
  // Search for existing contact by name
  const searchName = name.replace(/"/g, '\\"');
  const searchResult = await makeXeroRequest('GET', `/Contacts?where=${encodeURIComponent(`Name=="${searchName}"`)}`);

  if (searchResult.Contacts?.length > 0) {
    return searchResult.Contacts[0];
  }

  // Create new contact
  const newContact = {
    Name: name,
    EmailAddress: email || '',
    FirstName: firstName || '',
    LastName: lastName || '',
  };
  // Optional, admin-approved details (billingService.normalizeBillingExtras):
  // the ABN goes in Xero's TaxNumber, and the address as the contact's
  // street address. Only sent when present, so contacts without them are
  // created exactly as before. An existing contact (matched by name above)
  // is never modified.
  if (taxNumber) newContact.TaxNumber = taxNumber;
  if (address?.line1) {
    newContact.Addresses = [
      {
        AddressType: 'STREET',
        AddressLine1: address.line1,
        City: address.suburb,
        Region: address.state,
        PostalCode: address.postcode,
        Country: 'Australia',
      },
    ];
  }

  const result = await makeXeroRequest('POST', '/Contacts', { Contacts: [newContact] });
  return result.Contacts?.[0] || null;
}

/** Read-only. A contact by its Xero ContactID, or null if it no longer exists (404). Any other failure throws. */
export async function getContactById(contactId) {
  if (!contactId) return null;
  try {
    const result = await makeXeroRequest('GET', `/Contacts/${encodeURIComponent(contactId)}`);
    return result.Contacts?.[0] || null;
  } catch (err) {
    if (/\(404\)/.test(err?.message || '')) return null;
    throw err;
  }
}

/** Read-only — never creates. Used by the Xero connection diagnostic
 * to check whether its dedicated test contact already exists, without
 * ever causing a side effect itself. */
export async function searchContactByName(name) {
  const searchName = name.replace(/"/g, '\\"');
  const result = await makeXeroRequest('GET', `/Contacts?where=${encodeURIComponent(`Name=="${searchName}"`)}`);
  return result.Contacts?.[0] || null;
}

/** Read-only. Confirms which Xero organisation the stored tokens are
 * actually connected to — distinct from isXeroConnected (which only
 * checks that SOME token is stored, not that it's valid or for the
 * org you expect). */
export async function getOrganisation() {
  const result = await makeXeroRequest('GET', '/Organisation');
  return result.Organisations?.[0] || null;
}

/** Read-only. The organisation's tax rates, so a caller can confirm a tax type (e.g. 'BASEXCLUDED')
 * exists and can be applied to revenue before anything invoices with it. */
export async function getTaxRates() {
  const result = await makeXeroRequest('GET', '/TaxRates');
  return result.TaxRates || [];
}

/** Read-only. EVERY invoice carrying exactly this Reference (any status), unlike
 * findInvoiceByReference which returns only the first. */
export async function listInvoicesByReference(reference) {
  const safeReference = String(reference || '').replace(/"/g, '\\"');
  const result = await makeXeroRequest('GET', `/Invoices?where=${encodeURIComponent(`Reference=="${safeReference}"`)}`);
  return result.Invoices || [];
}

/** Read-only. Every invoice for one contact (any status). */
export async function listInvoicesForContact(contactId) {
  const result = await makeXeroRequest('GET', `/Invoices?ContactIDs=${encodeURIComponent(contactId)}`);
  return result.Invoices || [];
}

/** Read-only. Confirms a given account code actually exists in the
 * connected org's chart of accounts before anything tries to invoice
 * against it. */
export async function getAccountByCode(code) {
  const result = await makeXeroRequest('GET', `/Accounts?where=Code=="${code}"`);
  return result.Accounts?.[0] || null;
}

// ═══════════════════════════════════════════════════════════════════════════
// XERO API: Invoices
// ═══════════════════════════════════════════════════════════════════════════

// The invoice body shared by createInvoice and updateDraftInvoice, so a draft that is later
// approved is built exactly like a directly created invoice.
function invoicePayload({ contactId, lineItems, reference, date, dueDate, accountCode, taxType, status }) {
  // ZERO_GST_TAX_TYPE ('BASEXCLUDED' — Premarket is not GST registered; see xeroTaxTypes.js) or
  // 'OUTPUT' (GST on income, 10%, if that ever changes). Each line item normally carries its own
  // taxType (send/route.js derives it per property, from that property's own snapshotted
  // gstAmount — different properties in the same consolidated invoice could in principle have
  // been charged under different settings if gstRate changed between them). `taxType` here is
  // only a fallback default for a line item that doesn't specify its own — never a value this
  // function invents or defaults to GST on its own.
  const defaultTaxType = taxType || ZERO_GST_TAX_TYPE;
  return {
    Type: 'ACCREC',
    Contact: { ContactID: contactId },
    LineItems: lineItems.map((li) => ({
      Description: li.description,
      Quantity: li.quantity,
      UnitAmount: li.unitAmount, // ex-GST
      AccountCode: accountCode || '200',
      TaxType: li.taxType || defaultTaxType,
    })),
    Reference: reference || '',
    // The invoice date, when given (see services/invoiceDates.js). Left out, Xero uses today
    // on the organisation's calendar.
    ...(date ? { Date: date } : {}),
    DueDate: dueDate || '',
    // Every real caller (send/route.js) relies on this defaulting to
    // AUTHORISED — unchanged. Only the Xero connection diagnostic and the
    // invoice preview pass 'DRAFT' explicitly, specifically so it never becomes
    // payable or reaches Xero's own invoice-reminder automation.
    Status: status || 'AUTHORISED',
    LineAmountTypes: 'Exclusive',
  };
}

export async function createInvoice({ contactId, lineItems, reference, date, dueDate, accountCode, taxType, status, idempotencyKey }) {
  const invoice = invoicePayload({ contactId, lineItems, reference, date, dueDate, accountCode, taxType, status });

  // Optional, deliberately not set by every caller (default undefined
  // => no header => unchanged behaviour): a caller that passes one is
  // telling Xero "if a request with this exact key already succeeded,
  // hand me back that same invoice rather than creating a second one"
  // — Xero's own documented idempotency support, the one mechanism
  // that can close a true blind-timeout race (this code never learns
  // whether its own request reached Xero, but a retry carrying the
  // same key is safe either way). See send/route.js for the real
  // caller that relies on this.
  const result = await makeXeroRequest(
    'POST',
    '/Invoices',
    { Invoices: [invoice] },
    true,
    idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}
  );
  return result.Invoices?.[0] || null;
}

/**
 * Rewrites an existing Xero DRAFT invoice (contact, every line, reference, dates) and sets its
 * status: 'DRAFT' keeps it a draft (refreshing an invoice preview); 'AUTHORISED' approves it
 * (the real Send, approving the previewed draft so its invoice number is kept). Any other
 * status is refused. Callers must have confirmed the invoice is still a DRAFT: Xero itself
 * also refuses to change the lines of an approved invoice.
 */
export async function updateDraftInvoice({ invoiceId, contactId, lineItems, reference, date, dueDate, accountCode, taxType, status, idempotencyKey }) {
  if (!invoiceId) throw new Error('updateDraftInvoice needs the draft invoice id');
  if (status !== 'DRAFT' && status !== 'AUTHORISED') throw new Error(`updateDraftInvoice refuses status ${status}`);
  const invoice = { InvoiceID: invoiceId, ...invoicePayload({ contactId, lineItems, reference, date, dueDate, accountCode, taxType, status }) };
  const result = await makeXeroRequest(
    'POST',
    '/Invoices',
    { Invoices: [invoice] },
    true,
    idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}
  );
  return result.Invoices?.[0] || null;
}

/** Deletes a Xero DRAFT invoice (status DELETED). Xero refuses this for an approved invoice,
 * which can only be voided, so this can never remove a real, payable invoice. */
export async function deleteDraftInvoice(invoiceId) {
  if (!invoiceId) throw new Error('deleteDraftInvoice needs the draft invoice id');
  const result = await makeXeroRequest('POST', '/Invoices', { Invoices: [{ InvoiceID: invoiceId, Status: 'DELETED' }] });
  return result.Invoices?.[0] || null;
}

/** Read-only. The invoice PDF exactly as Xero renders it (the organisation's own branding
 * theme), as a Buffer. */
export async function getInvoicePdf(invoiceId) {
  if (!invoiceId) throw new Error('getInvoicePdf needs an invoice id');
  return makeXeroRequest('GET', `/Invoices/${encodeURIComponent(invoiceId)}`, null, true, { Accept: 'application/pdf' }, 'buffer');
}

/** Read-only. One invoice by its Xero InvoiceID (with its lines), or null if Xero has no such
 * invoice (404). Any other failure throws. */
export async function getInvoiceById(invoiceId) {
  if (!invoiceId) return null;
  try {
    const result = await makeXeroRequest('GET', `/Invoices/${encodeURIComponent(invoiceId)}`);
    return result.Invoices?.[0] || null;
  } catch (err) {
    if (/\(404\)/.test(err?.message || '')) return null;
    throw err;
  }
}

/** Read-only. Xero's own history for one invoice (created, approved, sent/emailed, paid…), as
 * Xero recorded it: [{ Changes, DateUTCString, DateUTC, User, Details }]. */
export async function getInvoiceHistory(invoiceId) {
  if (!invoiceId) return [];
  const result = await makeXeroRequest('GET', `/Invoices/${encodeURIComponent(invoiceId)}/History`);
  return result?.HistoryRecords || [];
}

// Emails the invoice to its contact. Xero answers 204 No Content when it accepts the email,
// so a successful call resolves to null (see parseXeroBody); any failure throws.
export async function sendInvoice(invoiceId) {
  return makeXeroRequest('POST', `/Invoices/${invoiceId}/Email`);
}

/**
 * Read-only. Used as a pre-flight reconciliation check before
 * creating an invoice for an item/record that has no stored
 * xeroInvoiceId yet — covers the scenario a reference string or an
 * Idempotency-Key can't cover alone: this process sent a create
 * request, got no response at all (a timeout, a dropped connection),
 * and genuinely does not know whether Xero's side actually processed
 * it. Checking "does an invoice with this exact reference already
 * exist" before retrying answers that question directly, rather than
 * assuming either way.
 *
 * Deliberately not the ONLY protection against a duplicate — see
 * send/route.js's own comment for why this and the Idempotency-Key
 * passed to createInvoice are complementary, not alternatives: this
 * check and the eventual write are two separate round-trips, so two
 * concurrent retries could in principle both pass this check before
 * either one creates anything — the Idempotency-Key is what closes
 * that specific gap, atomically, at the moment of the write itself.
 */
//
// A DELETED invoice is skipped: in Xero only a draft (never an approved invoice) can be
// deleted, so it never billed anyone. It is typically a discarded invoice preview for
// the same run item, and must not stand in the way of creating the real invoice.
export async function findInvoiceByReference(reference) {
  const safeReference = String(reference || '').replace(/"/g, '\\"');
  const whereClause = `Reference=="${safeReference}"`;
  const result = await makeXeroRequest('GET', `/Invoices?where=${encodeURIComponent(whereClause)}`);
  return (result.Invoices || []).find((inv) => inv?.Status !== 'DELETED') || null;
}

export async function getInvoiceStatus(invoiceId) {
  const result = await makeXeroRequest('GET', `/Invoices/${invoiceId}`);
  return result.Invoices?.[0] || null;
}

// Read-only: GET /Invoices?IDs=... (comma-separated), in chunks so the URL stays well within limits.
// Each invoice includes Xero's own Status, Total, AmountPaid, AmountCredited, AmountDue, DueDate
// and FullyPaidOnDate (see xeroInvoiceState.js for how those are interpreted).
const INVOICE_ID_CHUNK = 40;
export async function batchGetInvoiceStatuses(invoiceIds) {
  const unique = [...new Set((invoiceIds || []).filter(Boolean))];
  if (!unique.length) return [];
  const out = [];
  for (let i = 0; i < unique.length; i += INVOICE_ID_CHUNK) {
    const ids = unique.slice(i, i + INVOICE_ID_CHUNK).map(encodeURIComponent).join(',');
    const result = await makeXeroRequest('GET', `/Invoices?IDs=${ids}`);
    out.push(...(result?.Invoices || []));
  }
  return out;
}

/**
 * A lightweight, supported, READ-ONLY connection check: GET https://api.xero.com/connections
 * (needs no extra scope; the same call the OAuth callback and Disconnect already use). It goes
 * through the shared token mechanism, so on a quiet day it also performs the normal token refresh
 * that keeps Xero's 60-day refresh-token window from lapsing. Returns { ok, tenantConnected }.
 */
export async function checkXeroConnection() {
  const tokens = await getXeroTokens();
  const connections = await makeXeroRequest('GET', XERO_CONNECTIONS_URL);
  const list = Array.isArray(connections) ? connections : [];
  const tenantConnected = tokens?.tenant_id ? list.some((c) => c.tenantId === tokens.tenant_id) : list.length > 0;
  return { ok: tenantConnected, tenantConnected, connectionCount: list.length };
}

// ═══════════════════════════════════════════════════════════════════════════
// XERO API: Invoice run item sync
// ═══════════════════════════════════════════════════════════════════════════

export async function updateInvoiceRunItem(xeroInvoiceId, statusData) {
  const snap = await adminDb
    .collection('invoiceRunItems')
    .where('xeroInvoiceId', '==', xeroInvoiceId)
    .limit(1)
    .get();

  if (snap.empty) return null;

  // The exact same rules as the daily sync, the "Sync from Xero" button and the webhook
  // (xeroInvoiceState.buildItemPaymentUpdate), so they can never disagree.
  const doc = snap.docs[0];
  const statusData2 = { ...statusData, Status: statusData.Status || statusData.status };
  await doc.ref.update({ ...buildItemPaymentUpdate(doc.data() || {}, statusData2), lastSyncedAt: FieldValue.serverTimestamp() });
  return doc.id;
}
