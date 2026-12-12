import { createHash } from "node:crypto";
import { emailField } from "./security.js";

export function authorizationUrl(config, redirect, state, verifier) {
  const url = new URL(config.authorize);
  url.search = new URLSearchParams({
    client_id:config.clientId,redirect_uri:redirect,response_type:"code",scope:"email",state,
    code_challenge:createHash("sha256").update(verifier).digest("base64url"),code_challenge_method:"S256",
  });
  return url.href;
}

export async function friendenIdentity(config, redirect, code, verifier) {
  const call = config.fetch || fetch;
  const api = new URL(config.api);
  const request = (path,options) => call(new URL(path,api),{...options,redirect:"error",signal:AbortSignal.timeout(6500)});
  const response = await request("/users/oauth/token",{
    method:"POST",
    body:new URLSearchParams({grant_type:"authorization_code",client_id:config.clientId,redirect_uri:redirect,code,code_verifier:verifier}),
  });
  if (!response.ok) throw new Error("Frienden token exchange failed");
  const credential = await response.json();
  if (!/^[\w.~-]{16,2048}$/.test(credential.access_token||"") || credential.token_type?.toLowerCase()!=="bearer") throw new Error("Invalid Frienden token");
  const headers = {Authorization:"Bearer "+credential.access_token};
  let identity;
  try {
    const result = await request("/users/oauth/userinfo",{headers});
    if (!result.ok) throw new Error("Frienden identity unavailable");
    identity = await result.json();
  } finally {
    void request("/users/oauth/revoke",{headers,method:"POST"}).catch(()=>{});
  }
  if (!/^sermo:\d+:\d+$/.test(identity.sub||"")) throw new Error("Invalid Frienden subject");
  if (identity.email_verified!==true || typeof identity.email!=="string") return null;
  return {subject:identity.sub,email:emailField(new URLSearchParams({email:identity.email}))};
}
