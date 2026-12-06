/* Talks to Supabase. The app only calls database functions (see
   supabase/schema.sql); it never reads or writes tables directly. */

const DB_ON = Boolean(typeof SUPABASE_URL === 'string' && SUPABASE_URL && SUPABASE_KEY);

async function rpc(name, args = {}) {
  const headers = { 'Content-Type': 'application/json', apikey: SUPABASE_KEY };
  // Older "anon" keys are tokens (they start with eyJ) and are also sent this way
  if (SUPABASE_KEY.startsWith('eyJ')) headers.Authorization = 'Bearer ' + SUPABASE_KEY;
  const response = await fetch(`${SUPABASE_URL.replace(/\/+$/, '')}/rest/v1/rpc/${name}`,
    { method: 'POST', headers, body: JSON.stringify(args) });
  const text = await response.text();
  const body = text ? JSON.parse(text) : null;
  if (!response.ok) throw new Error((body && body.message) || 'The library system did not respond.');
  return body;
}
