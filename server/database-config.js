// A Zomro deployment must never silently resume using a quota-limited remote DB.
export function assertDatabaseLocation(env = process.env, requireLocal = env.VYX_DATABASE_LOCAL_ONLY === '1') {
  let url;
  try { url = new URL(env.DATABASE_URL); } catch { throw Error('Database connection is not configured.'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw Error('Unsupported database connection.');
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (requireLocal && !local) throw Error('This deployment requires the local PostgreSQL database.');
  return {local};
}
