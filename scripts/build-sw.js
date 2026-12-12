import { readdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { installShareTarget } from "./share-target-worker.js";
async function filesIn(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  return (
    await Promise.all(
      entries.map((e) =>
        e.isDirectory()
          ? filesIn(path.join(dir, e.name))
          : [path.join(dir, e.name)],
      ),
    )
  ).flat();
}
const files = (await filesIn("dist")).filter((file) => !file.endsWith("sw.js"));
const hash = createHash("sha256");
for (const file of files) hash.update(await readFile(file));
const shareTargetSource = `(${installShareTarget.toString()})(self);`;
hash.update(shareTargetSource);
const cache = "realvalue-shell-" + hash.digest("hex").slice(0, 12);
const urls = ["/", ...files.map((file) => "/" + file.replace(/^dist\//, ""))];
const sw = `// Generated from the exact build. APIs, photos, questions and user data are never cached.
const CACHE=${JSON.stringify(cache)};
const SHELL=${JSON.stringify(urls)};
${shareTargetSource}
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(SHELL)).then(()=>self.skipWaiting()));});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('realvalue-shell-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(request.method!=='GET'||url.origin!==self.location.origin||url.pathname.startsWith('/api/')||url.pathname.startsWith('/__manus/'))return;
 if(request.mode==='navigate'){
  event.respondWith(fetch(request).catch(()=>caches.open(CACHE).then(cache=>cache.match('/'))));return;
 }
 if(!SHELL.includes(url.pathname))return;
 event.respondWith(caches.open(CACHE).then(cache=>cache.match(url.pathname).then(hit=>hit||fetch(request))));
});
`;
await writeFile("dist/sw.js", sw);
console.log("Built offline shell:", urls.length, "local assets.");
