import { createHash, randomBytes } from "node:crypto";
import { emailField } from "./security.js";

export const friendenEndpoints = Object.freeze({
  authorize:"https://frienden.jyonn.space/oauth/authorize",
  api:"https://api.sermo.jyonn.space",
});
export const friendenCallback = "/auth/frienden/callback";
export function validFriendenClientId(value) { return /^[a-z0-9][a-z0-9_-]{1,63}$/.test(value||""); }

export class FriendenVerificationRequired extends Error {}

export function authorizationUrl(config, redirect, state, verifier) {
  const url = new URL(config.authorize);
  url.search = new URLSearchParams({
    client_id:config.clientId,redirect_uri:redirect,response_type:"code",scope:"email",state,
    code_challenge:createHash("sha256").update(verifier).digest("base64url"),code_challenge_method:"S256",
  });
  return url.href;
}

export async function verifyFriendenRegistration(config, origin) {
  const canonical = new URL(origin);
  if (canonical.protocol!=="https:" || canonical.origin!==origin) throw new Error("Use the exact HTTPS origin with no path.");
  if (!validFriendenClientId(config.clientId)) throw new Error("Use the separately registered Memora client ID.");
  const redirect = origin+friendenCallback;
  const sample = new URL(authorizationUrl(config,redirect,randomBytes(24).toString("base64url"),randomBytes(48).toString("base64url")));
  const metadata = new URL("/users/oauth/metadata",config.api);
  metadata.search = sample.search;
  const response = await (config.fetch||fetch)(metadata,{redirect:"error",signal:AbortSignal.timeout(6500)});
  if (!response.ok) {
    if (response.status===400) throw new Error("Frienden did not approve this client, callback or email scope.");
    throw new Error("Frienden registration could not be verified (HTTP "+response.status+").");
  }
  const result = await response.json();
  if (result?.id!==config.clientId || result?.callback!==redirect || !Array.isArray(result?.scopes) || result.scopes.length!==1 || result.scopes[0]!=="email") {
    throw new Error("Frienden returned unexpected registration details.");
  }
  const name=typeof result.name==="string"?result.name.trim().replace(/\s*\u00b7\s*/g," "):"";
  if (!/^(?:念归(?:\s+Memora)?|Memora(?:\s+念归)?)$/i.test(name)) {
    throw new Error("Frienden did not identify this as a dedicated Memora application.");
  }
  return {clientId:config.clientId,callback:redirect,scope:"email",consentTested:false};
}

async function expectFrienden(response, fallback) {
  if (response.ok) return;
  if (response.status===403) {
    const payload = await response.json().catch(()=>null);
    if (payload?.error==="verification_required") throw new FriendenVerificationRequired();
  }
  throw new Error(fallback);
}

export async function friendenIdentity(config, redirect, code, verifier) {
  const call = config.fetch || fetch;
  const api = new URL(config.api);
  const request = (path,options) => call(new URL(path,api),{...options,redirect:"error",signal:AbortSignal.timeout(6500)});
  const response = await request("/users/oauth/token",{
    method:"POST",
    body:new URLSearchParams({grant_type:"authorization_code",client_id:config.clientId,redirect_uri:redirect,code,code_verifier:verifier}),
  });
  await expectFrienden(response,"Frienden token exchange failed");
  const credential = await response.json();
  if (typeof credential?.access_token!=="string" || !/^[\w.~-]{16,2048}$/.test(credential.access_token) || typeof credential.token_type!=="string" || credential.token_type.toLowerCase()!=="bearer") throw new Error("Invalid Frienden token");
  const headers = {Authorization:"Bearer "+credential.access_token};
  let identity;
  try {
    if (credential.scope!=="email") throw new Error("Unexpected Frienden token scope");
    const result = await request("/users/oauth/userinfo",{headers});
    await expectFrienden(result,"Frienden identity unavailable");
    identity = await result.json();
  } finally {
    void request("/users/oauth/revoke",{headers,method:"POST"}).catch(()=>{});
  }
  if (!/^sermo:\d+:\d+$/.test(identity.sub||"")) throw new Error("Invalid Frienden subject");
  if (identity.email_verified!==true || typeof identity.email!=="string") return null;
  return {subject:identity.sub,email:emailField(new URLSearchParams({email:identity.email}))};
}
