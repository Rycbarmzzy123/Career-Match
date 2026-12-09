/**
 * Invite-only access for the hosted user test: every page, API call and static file needs the shared
 * test password (HTTP Basic auth; any user name). Without a valid configuration the site stays closed.
 * No Node-only APIs here: this runs in the request proxy.
 */
export const INVITE_REALM = "CareerMatch user test";
export const inviteMode = (env: Record<string, string | undefined> = process.env) => env.CAREERMATCH_ACCESS === "invite";
/** Invite mode with a usable password (12+ characters). Restricted sources load only when this is true. */
export const inviteConfigured = (env: Record<string, string | undefined> = process.env) =>
  inviteMode(env) && (env.CAREERMATCH_INVITE_PASSWORD ?? "").length >= 12;

function sameText(a: string, b: string) {
  // Constant-time over the longer input, so timing does not reveal how much of the password matched.
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
export function inviteAllowed(authorization: string | null, env: Record<string, string | undefined> = process.env) {
  if (!inviteConfigured(env) || !authorization?.startsWith("Basic ")) return false;
  let decoded = "";
  try { decoded = new TextDecoder().decode(Uint8Array.from(atob(authorization.slice(6).trim()), c => c.charCodeAt(0))); } catch { return false; }
  const colon = decoded.indexOf(":");
  return colon >= 0 && sameText(decoded.slice(colon + 1), env.CAREERMATCH_INVITE_PASSWORD!);
}
