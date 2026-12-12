import { createHmac } from "node:crypto";
import sharp from "sharp";
import { digest, equals, field, InputError, token } from "./security.js";

export const photoLimits = Object.freeze({
  album:24, batch:6, fileBytes:8*1024*1024, batchBytes:24*1024*1024,
});

const ticketLifetime = 24*60*60*1000;
const sign = (secret, prefix, fields) => createHmac("sha256",secret).update(JSON.stringify([prefix,...fields])).digest("hex");

export function photoTicket(secret, space, sessionKey, now, visibility, earlier) {
  const expires = earlier?.expires ?? now+ticketLifetime, nonce = earlier?.nonce ?? token(12);
  return [expires,visibility,nonce,sign(secret,"photo-ticket-v2",[space,sessionKey,expires,visibility,nonce])].join(".");
}

export function checkPhotoTicket(raw, secret, space, sessionKey, now) {
  const parts = typeof raw==="string" && raw.match(/^(\d{13})\.(private|public|restricted)\.([A-Za-z\d_-]{16})\.([a-f\d]{64})$/);
  const expires = Number(parts?.[1]);
  if (!parts || expires>now+ticketLifetime || !equals(parts[4],sign(secret,"photo-ticket-v2",[space,sessionKey,expires,parts[2],parts[3]]))) {
    throw new InputError("这次上传标识无效，请重新打开相册。");
  }
  if (expires<=now) throw new InputError("本批上传的确认期限已过。请先查看相册，再决定是否重新上传。",409);
  const nonce = parts[3];
  return {key:sign(secret,"photo-upload-key-v2",[space,sessionKey,expires,nonce]),expires,nonce,visibility:parts[2]};
}

export async function photoProof(queue, secret, key) {
  const ordered = [];
  for (const {file,caption} of queue) ordered.push([digest(Buffer.from(await file.arrayBuffer())),caption]);
  return sign(secret,"photo-batch-v1",[key,ordered]);
}

export function photoQueue(data) {
  const files = data.getAll("photo").filter(file=>!(file instanceof File) || file.size || file.name);
  if (!files.length) throw new InputError("请选择至少一张照片。");
  if (files.length>photoLimits.batch) throw new InputError("一次最多可选 6 张照片，本次没有保存任何照片。");
  if (files.some(value=>!(value instanceof File))) throw new InputError("收不到选中的照片，请重新选择。");
  if (files.reduce((size,file)=>size+file.size,0)>photoLimits.batchBytes) {
    throw new InputError("一批照片总计不能超过 24 MB，本次没有保存任何照片。",413);
  }
  return files.map((file,i)=>{
    const label = "第 "+(i+1)+" 张（"+file.name.slice(0,75)+"）";
    if (!file.size || file.size>photoLimits.fileBytes) throw new InputError(label+"是空文件或超过 8 MB，本次没有保存任何照片。");
    const fallback = files.length===1 ? data.get("caption") : "";
    const text = data.get("caption."+i) ?? fallback;
    return { file, label, caption:field(new URLSearchParams({caption:String(text||"")}),"caption",{max:120,label:"第 "+(i+1)+" 张的说明"}) };
  });
}

export async function preparePhotos(queue) {
  const cleaned = [];
  // Decode sequentially; a batch is written only after all images have passed.
  for (const {file,caption,label} of queue) {
    let image, preview, coverImage, format;
    try {
      const source = sharp(Buffer.from(await file.arrayBuffer()),{limitInputPixels:40000000,failOn:"error"});
      const info = await source.metadata();
      format = info.format;
      if (!["jpeg","png","webp"].includes(info.format) || (info.pages || 1)>1) throw new Error("not a still image");
      image = await source.rotate().resize(1600,1600,{fit:"inside",withoutEnlargement:true}).webp({quality:82}).timeout({seconds:8}).toBuffer();
      // Derive the smaller copy from the normalized image, not from the original upload.
      if (Math.max(info.width,info.height)>480) {
        const small = await sharp(image).resize(480,480,{fit:"inside",withoutEnlargement:true}).webp({quality:75}).timeout({seconds:4}).toBuffer();
        if (small.length<image.length) preview = small;
      }
      if (preview && Math.max(info.width,info.height)>900) {
        const display = await sharp(image).resize(900,900,{fit:"inside",withoutEnlargement:true}).webp({quality:78}).timeout({seconds:4}).toBuffer();
        if (display.length<image.length) coverImage = display;
      }
    } catch {
      const appleFormat = format==="heif" || /^image\/(?:heic|heif)(?:-sequence)?$/i.test(file.type) || /\.(?:heic|heif)$/i.test(file.name);
      throw new InputError("无法处理"+label+"。"+(appleFormat?"如果这是 HEIC 照片，请先另存为 JPG 或 PNG 再上传。":"请选择可正常打开的 JPG、PNG 或静态 WebP。")+"本次没有保存任何照片。");
    }
    cleaned.push({caption,image,preview,coverImage});
  }
  return cleaned;
}
