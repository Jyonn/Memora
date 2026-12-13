import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { album, albumSheet, holdingPrivacy, home, layout, memorial, pagesDirectory, pagesInvitation, pagesMemorial, pagesSharing, pagesStart, pagesStory, problem } from "../src/views.js";
import { example, examplePhotos, exampleMemories, exampleYearbook } from "../src/example.js";
import { yearbook } from "../src/views.js";

export const appHost = "https://api.memora.jyonn.space";
const assets = ["mark.svg","windowsill.webp","windowsill-small.webp","archive-canal.webp","archive-canal-small.webp","archive-table.webp","evening-lamp.webp","zhou-portrait.webp","zhou-portrait-small.webp"];

function routes(html,api,enableStart,holding) {
  return html.replace(/href="(\/[^"]*)"/g,(attribute,path)=>{
    if (holding && (path==="/privacy"||path==="/privacy/")) return 'href="/privacy/"';
    if (enableStart && path==="/login?next=create") return 'href="/start/?next=create" data-enter="create"';
    if (enableStart && path==="/login") return 'href="/spaces/" data-enter="spaces"';
    if (enableStart && path==="/spaces/") return 'href="/spaces/"';
    if (/^\/(?:login|spaces|privacy)(?:[/?#]|$)/.test(path)) return 'href="'+api+path+'"';
    if (!/^\/example(?:\/|[?#]|$)/.test(path)) return attribute;
    const parts = path.match(/^([^?#]*)(.*)$/);
    return 'href="'+parts[1].replace(/\/?$/,"/")+parts[2]+'"';
  });
}

export async function buildPages(output,{api=appHost,enableStart=false,holding=!enableStart,friendenOnly=true}={}) {
  if (holding&&enableStart) throw new Error("A holding site cannot serve interactive routes.");
  const url = new URL(api);
  if (url.origin!==api || (url.protocol!=="https:" && !(url.protocol==="http:"&&url.hostname==="127.0.0.1"))) throw new Error("Use a canonical HTTPS app origin.");
  const root = resolve(output);
  await mkdir(root);
  const put = async (file, contents) => {
    const target = join(root,file);
    await mkdir(dirname(target),{recursive:true});
    await writeFile(target,contents,{flag:"wx"});
  };
  const source = file => readFile(new URL("../public/"+file,import.meta.url));
  const bundles = {};
  for (const file of ["app.js","styles.css"]) {
    const bytes = await source(file);
    bundles["/"+file] = {version:createHash("sha256").update(bytes).digest("hex").slice(0,16)};
    await put(file,bytes);
  }
  for (const file of [...assets,"winter-lake.webp"]) await put("assets/"+file,await source("assets/"+file));
  const document = (file,title,body,options) => {
    const html=routes(layout(title+" · 念归",body,{bundles,holding,entryApi:enableStart?api:null,...options}),api,enableStart,holding);
    return put(file,html);
  };
  await document("index.html","为想念留一处地方",home({holding}),{index:true,home:true});
  if (holding) await document("privacy/index.html","隐私与使用",holdingPrivacy());
  await document("example/index.html","虚构示例",memorial(example,{example:true,holding,photos:examplePhotos,memories:exampleMemories}),{reading:true});
  await document("example/album/index.html","相册 · 虚构示例",albumSheet(example,examplePhotos,{example:true}));
  for (const [index,photo] of examplePhotos.entries()) await document("example/album/"+photo.id+"/index.html","相册 · 虚构示例",album(example,examplePhotos,index,{example:true}));
  if (enableStart) {
    await document("example/yearbook/index.html","岁末年册 · 虚构示例",yearbook(example,exampleYearbook),{});
    for (const [route,title,body,file,options] of [
      ["start","开始",pagesStart(api,friendenOnly),"pages-start.js"],
      ["spaces","我的纪念空间",pagesDirectory(api),"pages-directory.js"],
      ["story","整理纪念故事",pagesStory(api),"pages-story.js"],
      ["sharing","邀请亲友",pagesSharing(api),"pages-sharing.js"],
      ["invite","亲友邀请",pagesInvitation(api),"pages-invite.js",{invited:true}],
      ["remember","纪念空间",pagesMemorial(api),"pages-reading.js",{}],
    ]) {
      const script = await source(file);
      await put(file,script);
      const html = layout(title+" · 念归",body,{bundles,entryApi:api,...options}).replace("</head>",
        '<meta name="referrer" content="no-referrer">'+
        '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\'; style-src \'self\'; img-src \'self\''+(route==="remember"?" blob:":"")+'; connect-src '+api+'; form-action \'none\'; base-uri \'none\'"><script src="/'+file+'?v='+
        createHash("sha256").update(script).digest("hex").slice(0,16)+'" defer></script></head>');
      await put(route+"/index.html",routes(html,api,enableStart));
    }
    const relay=await source("pages-device.js"), version=createHash("sha256").update(relay).digest("hex").slice(0,16);
    await put("pages-device.js",relay);
    await put("device-cleared/index.html",'<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'+
      '<meta name="robots" content="noindex, nofollow"><meta name="referrer" content="no-referrer">'+
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\'; base-uri \'none\'; form-action \'none\'">'+
      '<title>念归 · 共享设备</title><script defer src="/pages-device.js?v='+version+'"></script></head><body data-clear-api="'+api+'"></body></html>');
  }
  await document("404.html","找不到页面",problem("这个页面暂时无法打开","如果你收到的是亲友邀请，请回到原消息，打开收到的完整链接。"));
  await put(".nojekyll","");
  await put("robots.txt","User-agent: *\nDisallow: /example/\nDisallow: /start/\nDisallow: /spaces/\nDisallow: /story/\nDisallow: /sharing/\nDisallow: /invite/\nDisallow: /remember/\nDisallow: /device-cleared/\n");
}

if (import.meta.url===pathToFileURL(process.argv[1]||".").href) {
  const [output,...extra]=process.argv.slice(2);
  if (!output || extra.length) throw new Error("Usage: npm run build:pages -- NEW_OUTPUT_DIRECTORY");
  await buildPages(output,{enableStart:process.env.MEMORA_PAGES_START==="1"});
}
