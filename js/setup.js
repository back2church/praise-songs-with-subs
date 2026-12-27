// The AI settings as a link, for the other computers of a church. The website and its code are
// public, so addresses never go in there; the link is passed on privately. The part after "#"
// is not sent to any server, and a key is never put in.

export const SETUP_FIELDS = ['aiEngine', 'aiUrl', 'aiModel', 'aiStyle', 'sttEngine', 'sttUrl', 'sttModel'];

export function setupLink(page, values) {
  const data = Object.fromEntries(SETUP_FIELDS.filter((id) => values[id]).map((id) => [id, values[id]]));
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  const code = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${String(page).replace(/#.*$/, '')}#ai=${code}`;
}

/** The settings in a link's "#ai=…" part, or null. Only known fields with plausible values. */
export function readSetup(hash) {
  const code = String(hash || '').match(/^#ai=([\w-]+)$/)?.[1];
  if (!code) return null;
  try {
    const bytes = Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const data = JSON.parse(new TextDecoder().decode(bytes));
    const out = {};
    for (const id of SETUP_FIELDS) {
      const v = data[id];
      if (typeof v !== 'string' || v.length > 2000) continue;
      if (/Url$/.test(id) && !/^https?:\/\/[^\s]+$/i.test(v)) continue;
      if (/Engine$/.test(id) && !['browser', 'server'].includes(v)) continue;
      out[id] = v;
    }
    return out.aiUrl || out.sttUrl ? out : null;
  } catch { return null; }
}
