// Hält nur die Programmdateien vor. Daten, Belege und Anmeldung werden nie gespeichert.
// Alle Apps unter jnznarf.github.io teilen sich einen Speicher: hier nur eigene Einträge löschen!
const PREFIX = new URL(self.registration.scope).pathname.split("/").at(-2) + "-";   // z. B. ladekosten-mercedes-
const CACHE = PREFIX + "v1";
const SHELL = ["./", "./anmeldung.js", "./daten.js", "./app.js", "./config.js", "./manifest.webmanifest",
  "./vendor/supabase.js", "./vendor/pdf.min.js", "./vendor/pdf.worker.min.js", "./vendor/jspdf.umd.min.js",
  "./vendor/jspdf.plugin.autotable.min.js", "./icons/logo.png", "./icons/icon-192.png"];

self.addEventListener("install", e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, {cache: "reload"})))).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || !e.request.url.startsWith(self.registration.scope)) return;
  const adresse = e.request.url.split(/[?#]/)[0];
  if (!SHELL.some(u => new URL(u, self.registration.scope).href === adresse)) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    try {
      const r = await fetch(adresse, {cache: "no-cache"});
      if (r.ok) e.waitUntil(c.put(adresse, r.clone()));
      return r;
    } catch (err) {
      return (await c.match(adresse)) || Response.error();
    }
  })());
});
