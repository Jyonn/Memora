import { randomUUID } from "node:crypto";

const endpoint = "https://api.resend.com/emails";
const messageId = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

export class DeliveryError extends Error {
  constructor(category) {
    super("Mail delivery "+category+".");
    this.category = category;
  }
}

export function makeMailer({key,from,request = fetch}) {
  return async function send(to,subject,text,{idempotencyKey = randomUUID()} = {}) {
    if (typeof idempotencyKey!=="string" || !/^[\w./-]{1,200}$/.test(idempotencyKey)) throw new Error("Invalid mail idempotency key.");
    let response;
    try {
      response = await request(endpoint,{
        method:"POST",redirect:"error",signal:AbortSignal.timeout(8000),
        headers:{Authorization:"Bearer "+key,"Content-Type":"application/json","Idempotency-Key":idempotencyKey},
        body:JSON.stringify({from,to:[to],subject,text}),
      });
    } catch { throw new DeliveryError("unconfirmed"); }
    if (!response.ok) {
      if (response.status===429) throw new DeliveryError("rate-limited");
      if (response.status>=400 && response.status<500) throw new DeliveryError("refused");
      throw new DeliveryError("unconfirmed");
    }
    const result = await response.json().catch(()=>null);
    if (typeof result?.id!=="string" || !messageId.test(result.id)) throw new DeliveryError("unconfirmed");
    return result.id;
  };
}
