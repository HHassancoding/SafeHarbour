import { AppError } from './domain.mjs';
import { resetDatabase } from './db.mjs';
import {
  approveAward, caseDetail, caseEvents, createCase, decideOverlap, evaluateCase, extractAssessment, requestClarification, saveAssessment,
} from './cases.mjs';
import { confirmReceipt, issuePayment, recipientWallet } from './payments.mjs';
import { dashboard, incidents } from './reporting.mjs';

const staff = ['field', 'approver'];
const field = ['field'];
const approver = ['approver'];
const recipient = ['recipient'];
const reference = '([A-Za-z0-9-]+)';

function route(method, path, roles, handle, { body = false, status = 200 } = {}) {
  return { method, pattern: new RegExp(`^${path}$`), roles, handle, body, status };
}

const routes = [
  route('GET', '/api/incidents', staff, ({ db }) => incidents(db)),
  route('GET', `/api/programmes/${reference}/dashboard`, staff, ({ db, id }) => dashboard(db, id)),
  route('POST', '/api/cases', field, ({ db, actor, body }) => createCase(db, actor, body), { body: true, status: 201 }),
  route('GET', `/api/cases/${reference}`, staff, ({ db, id }) => caseDetail(db, id)),
  route('POST', `/api/cases/${reference}/extract`, field, ({ db, id, actor, body }) => extractAssessment(db, id, actor, body), { body: true }),
  route('PUT', `/api/cases/${reference}/assessment`, field, ({ db, id, actor, body }) => saveAssessment(db, id, actor, body), { body: true }),
  route('POST', `/api/cases/${reference}/verify`, field, ({ db, id, actor, body }) => saveAssessment(db, id, actor, body, true), { body: true }),
  route('POST', `/api/cases/${reference}/evaluate`, approver, ({ db, id, actor, body }) => evaluateCase(db, id, actor, body), { body: true }),
  route('POST', `/api/cases/${reference}/approve`, approver, ({ db, id, actor, body }) => approveAward(db, id, actor, body), { body: true }),
  route('POST', `/api/cases/${reference}/clarification`, approver, ({ db, id, actor, body }) => requestClarification(db, id, actor, body), { body: true }),
  route('POST', `/api/cases/${reference}/overlap-review`, approver, ({ db, id, actor, body }) => decideOverlap(db, id, actor, body), { body: true }),
  route('POST', `/api/awards/${reference}/payments`, approver, ({ db, id, actor }) => issuePayment(db, id, actor)),
  route('GET', `/api/recipients/${reference}/wallet`, recipient, ({ db, id, actor }) => recipientWallet(db, actor, id)),
  route('POST', `/api/payments/${reference}/receipt`, recipient, ({ db, id, actor }) => confirmReceipt(db, id, actor)),
  route('GET', `/api/cases/${reference}/events`, staff, ({ db, id }) => caseEvents(db, id)),
  route('POST', '/api/demo/reset', staff, ({ db, allowReset }) => {
    if (!allowReset) throw new AppError(404, 'ENDPOINT_NOT_FOUND', 'This action is available in the local demo.');
    resetDatabase(db);
    return { reset: true };
  }),
];

async function readBody(req) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 100_000) throw new AppError(413, 'REQUEST_TOO_LARGE', 'This assessment request is too large.');
    chunks.push(chunk);
  }
  if (bytes === 0) return {};
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected JSON object');
    return value;
  } catch {
    throw new AppError(400, 'INVALID_JSON', 'Provide a valid JSON object.');
  }
}

function reply(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(data));
}

export function createApi(db, { allowReset = false } = {}) {
  return async function handleApi(req, res) {
    let id;
    try {
      const path = req.url.split('?')[0];
      const candidate = routes.find((entry) => entry.method === req.method && entry.pattern.test(path));
      if (!candidate) throw new AppError(404, 'ENDPOINT_NOT_FOUND', 'This action could not be found.');
      id = path.match(candidate.pattern)?.[1];
      const actorId = req.headers['x-demo-actor'];
      const actor = typeof actorId === 'string' ? db.prepare('SELECT * FROM actors WHERE id = ?').get(actorId) : null;
      if (!actor || !candidate.roles.includes(actor.role)) throw new AppError(403, 'ROLE_NOT_ALLOWED', 'Switch to the demo role authorised for this action.');
      const body = candidate.body ? await readBody(req) : {};
      const result = candidate.handle({ db, id, actor, body, allowReset });
      reply(res, result?.alreadyIssued === false ? 201 : candidate.status, result);
    } catch (error) {
      if (error instanceof AppError) {
        reply(res, error.status, { code: error.code, message: error.message, caseReference: error.caseReference ?? (id?.startsWith('RF-') ? id : null) });
      } else {
        console.error(error);
        reply(res, 500, { code: 'WORKSPACE_ERROR', message: 'The workspace could not complete this action. Try again.', caseReference: null });
      }
    }
  };
}
