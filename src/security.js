import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

export const token = (bytes = 24) => randomBytes(bytes).toString("base64url");
export const digest = (value) => createHash("sha256").update(value).digest("hex");
export const code = () => String(randomInt(0, 1000000)).padStart(6, "0");
export const codeHash = (secret, email, value) => createHmac("sha256", secret).update(email + ":" + value).digest("hex");
export const equals = (a, b) => {
  const left = Buffer.from(a,"hex"), right = Buffer.from(b,"hex");
  return left.length===right.length && timingSafeEqual(left,right);
};
export const cookieToken = (value) => /^[a-zA-Z0-9_-]{32}$/.test(value || "") ? value : "";

export function cookies(header = "") {
  return Object.fromEntries(header.split(";").map((part) => part.trim().split("=", 2)));
}

export function cookie(name, value, age, secure) {
  return `${name}=${value}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}

export class InputError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

export async function readBody(req, max) {
  if (Number(req.headers["content-length"] || 0) > max) throw new InputError("内容超过大小限制。", 413);
  const chunks = [];
  let size = 0;
  let exceeded = false;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) { exceeded = true; continue; }
    chunks.push(chunk);
  }
  if (exceeded) throw new InputError("内容超过大小限制。", 413);
  return Buffer.concat(chunks);
}

export function field(form, key, { min = 0, max, label, paragraph = false }) {
  const value = String(form.get(key) || "").trim();
  const length = [...(paragraph?value.replace(/\r\n/g,"\n"):value)].length;
  if (length < min) throw new InputError(`请填写${label}。`);
  if (length > max) throw new InputError(`${label}请控制在 ${max} 字以内。`);
  return value;
}

export function emailField(form) {
  const value = field(form, "email", { min: 1, max: 254, label: "邮箱" }).toLowerCase();
  if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,63}$/.test(value)) {
    throw new InputError("请输入有效的邮箱地址。");
  }
  return value;
}
