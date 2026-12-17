// Removes Your Day bearer secrets from anything sent to Sentry (errors, transactions, breadcrumbs): the personal
// presentation link token (in the /yourday/access/{token} path and the yd_presentation cookie) and the roster
// activation token (/yourday/activate?t=…). Everything else is passed through unchanged.

const RULES = [
  [/(\/yourday\/access\/)[A-Za-z0-9_-]+/g, '$1[redacted]'],
  [/(yd_presentation=)[^;,\s"]+/g, '$1[redacted]'],
  [/(\/yourday\/activate\?(?:[^#\s"]*&)?t=)[^&#\s"]+/g, '$1[redacted]'],
];

export function scrubString(s) {
  if (typeof s !== 'string' || !/yourday|yd_presentation/.test(s)) return s;
  return RULES.reduce((out, [re, to]) => out.replace(re, to), s);
}

function walk(v, depth = 0) {
  if (depth > 8 || v == null) return v;
  if (typeof v === 'string') return scrubString(v);
  if (Array.isArray(v)) return v.map((x) => walk(x, depth + 1));
  if (typeof v === 'object') {
    for (const k of Object.keys(v)) {
      if (k === 'yd_presentation') v[k] = '[redacted]';
      else v[k] = walk(v[k], depth + 1);
    }
  }
  return v;
}

/** For Sentry's beforeSend / beforeSendTransaction / beforeBreadcrumb. Never throws (a failure sends nothing extra). */
export function scrubSentryEvent(event) {
  try {
    return walk(event);
  } catch {
    return event;
  }
}
