import sharp from "sharp";
import { field, InputError } from "./security.js";

export const photoLimits = Object.freeze({
  album:24, batch:6, fileBytes:8*1024*1024, batchBytes:24*1024*1024,
});

export async function preparePhotos(data, available) {
  const files = data.getAll("photo").filter(file=>!(file instanceof File) || file.size || file.name);
  if (!files.length) throw new InputError("请选择至少一张照片。");
  if (files.length>photoLimits.batch) throw new InputError("一次最多可选 6 张照片，本次没有保存任何照片。");
  if (files.length>available) throw new InputError("相册剩余位置不足，本次没有保存任何照片。");
  if (files.some(value=>!(value instanceof File))) throw new InputError("收不到选中的照片，请重新选择。");
  if (files.reduce((size,file)=>size+file.size,0)>photoLimits.batchBytes) {
    throw new InputError("一批照片总计不能超过 24 MB，本次没有保存任何照片。",413);
  }
  const queue = files.map((file,i)=>{
    const fallback = files.length===1 ? data.get("caption") : "";
    const text = data.get("caption."+i) ?? fallback;
    return { file, caption:field(new URLSearchParams({caption:String(text||"")}),"caption",{max:120,label:"第 "+(i+1)+" 张的说明"}) };
  });
  const cleaned = [];
  // Decode sequentially; a batch is written only after all images have passed.
  for (const [index,{file,caption}] of queue.entries()) {
    const label = "第 "+(index+1)+" 张（"+file.name.slice(0,75)+"）";
    if (!file.size || file.size>photoLimits.fileBytes) {
      throw new InputError(label+"是空文件或超过 8 MB，本次没有保存任何照片。");
    }
    let image, preview, format;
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
    } catch {
      const appleFormat = format==="heif" || /^image\/(?:heic|heif)(?:-sequence)?$/i.test(file.type) || /\.(?:heic|heif)$/i.test(file.name);
      throw new InputError("无法处理"+label+"。"+(appleFormat?"如果这是 HEIC 照片，请先另存为 JPG 或 PNG 再上传。":"请选择可正常打开的 JPG、PNG 或静态 WebP。")+"本次没有保存任何照片。");
    }
    cleaned.push({caption,image,preview});
  }
  return cleaned;
}
