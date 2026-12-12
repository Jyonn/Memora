import { emailField, InputError } from "./security.js";

export function readPilotList(value) {
  if (!value) throw new Error("Closed pilot requires at least one approved organizer email.");
  const items = value.split(",").map(item=>item.trim()).filter(Boolean);
  if (!items.length || items.length>200) throw new Error("The pilot organizer list must contain 1 to 200 addresses.");
  try { return new Set(items.map(email=>emailField(new URLSearchParams({email})))); }
  catch (error) {
    if (error instanceof InputError) throw new Error("The pilot organizer list contains an invalid email.");
    throw error;
  }
}

export function releaseConfig(env, origin) {
  if (env.NODE_ENV!=="production") return {};
  const stage = env.RELEASE_STAGE;
  if (!["pilot","public"].includes(stage)) throw new Error("Set RELEASE_STAGE=pilot or RELEASE_STAGE=public explicitly.");
  if (!env.DATABASE_PATH) throw new Error("Set DATABASE_PATH to the designated database on persistent storage.");
  if (origin.protocol!=="https:") throw new Error("Production requires a canonical HTTPS origin.");
  if (stage==="pilot") return {stage,pilotOrganizers:readPilotList(env.PILOT_ORGANIZERS)};
  if (env.PILOT_ORGANIZERS) throw new Error("Remove PILOT_ORGANIZERS from public release configuration.");
  return {stage};
}
