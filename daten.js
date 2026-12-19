"use strict";
// Verbindung zu Supabase: Einträge, Belege, automatisches Auslesen, Dateien speichern.
window.ladekostenDaten = (sb, FZG) => {
  const BUCKET = "ladekosten-belege", TAB = "ladekosten_daten";
  const SAMMLUNGEN = ["rechnungen", "ladevorgaenge", "zusatzkosten", "kilometer", "fahrzeugkosten"];
  const stand = Object.fromEntries(SAMMLUNGEN.map(s => [s, new Map()])), hoerer = {};
  let signatur = null, schreibt = 0, links = new Map(), linksZeit = 0;
  const pruefe = ({data, error}) => { if (error) { const e = new Error(error.message || "Fehler"); e.code = error.code || error.statusCode || "Fehler"; throw e; } return data; };
  const melde = s => hoerer[s]?.([...stand[s]].map(([id, d]) => ({...structuredClone(d), _id: id})));

  async function laden(){
    const zeilen = [], vorher = schreibt;
    for (let von = 0; ; von += 1000) {
      const z = pruefe(await sb.from(TAB).select("sammlung,id,daten").eq("fahrzeug", FZG).order("sammlung").order("id").range(von, von + 999));
      zeilen.push(...z); if (z.length < 1000) break;
    }
    if (vorher !== schreibt) return;                 // währenddessen wurde hier gespeichert: nächster Abgleich übernimmt
    const neu = JSON.stringify(zeilen); if (neu === signatur) return; signatur = neu;
    for (const s of SAMMLUNGEN) stand[s] = new Map();
    for (const z of zeilen) stand[z.sammlung]?.set(z.id, z.daten);
    await verlinken();
    SAMMLUNGEN.forEach(melde);
  }
  // Zeitlich begrenzte Adressen für die Belege (1 Stunde gültig)
  async function verlinken(){
    const pfade = [...new Set(SAMMLUNGEN.flatMap(s => [...stand[s].values()]).map(d => d.asset).filter(Boolean))];
    if (!pfade.length) { links = new Map(); return; }
    try {
      const m = new Map();
      for (let i = 0; i < pfade.length; i += 500)
        for (const x of pruefe(await sb.storage.from(BUCKET).createSignedUrls(pfade.slice(i, i + 500), 3600))) if (x.signedUrl) m.set(x.path, x.signedUrl);
      links = m; linksZeit = Date.now();
    } catch (e) { console.warn("Belege:", e.message); }
  }
  async function schreibenAlle(eintraege){          // ein Aufruf = ganz oder gar nicht
    schreibt++;
    const jetzt = new Date().toISOString();
    try {
      for (let i = 0; i < eintraege.length; i += 500)
        pruefe(await sb.from(TAB).upsert(eintraege.slice(i, i + 500).map(([sammlung, id, daten]) => ({fahrzeug: FZG, sammlung, id, daten, geaendert_am: jetzt})), {onConflict: "fahrzeug,sammlung,id"}));
    } finally { schreibt++; signatur = null; }
    for (const [s, id, d] of eintraege) stand[s].set(id, structuredClone(d));
    if (eintraege.some(([, , d]) => d.asset && !links.has(d.asset))) await verlinken();
    [...new Set(eintraege.map(e => e[0]))].forEach(melde);
  }
  async function loeschen(sammlung, ids){
    if (!ids.length) return;
    schreibt++;
    try { pruefe(await sb.from(TAB).delete().eq("fahrzeug", FZG).eq("sammlung", sammlung).in("id", ids)); } finally { schreibt++; signatur = null; }
    ids.forEach(id => stand[sammlung].delete(id)); melde(sammlung);
  }

  const ENDUNG = {"application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic"};
  const belege = {
    typ: (name, typ) => ENDUNG[typ] ? typ : /\.pdf$/i.test(name) ? "application/pdf" : /\.heic$/i.test(name) ? "image/heic" : typ,
    async hochladen(blob, typ, sha){                 // Name = Prüfsumme: dieselbe Datei liegt nie doppelt
      const pfad = `${FZG}/${sha}.${ENDUNG[typ] || "bin"}`;
      pruefe(await sb.storage.from(BUCKET).upload(pfad, new Blob([blob], {type: typ}), {contentType: typ, upsert: true}));
      return pfad;
    },
    async loeschen(pfad){                            // nur, wenn kein anderer Eintrag die Datei noch braucht
      if (pfad && !SAMMLUNGEN.some(s => [...stand[s].values()].some(d => d.asset === pfad))) pruefe(await sb.storage.from(BUCKET).remove([pfad]));
    },
    async holen(pfad){ return pruefe(await sb.storage.from(BUCKET).download(pfad)); },
    link: pfad => links.get(pfad) || null,
  };

  // Bild verkleinern und als JPEG (auch HEIC vom iPhone) für das Auslesen vorbereiten
  async function alsJpeg(blob){
    const url = URL.createObjectURL(blob);
    try {
      const b = new Image(); b.src = url;
      try { await b.decode(); } catch { const e = new Error("Dieses Bildformat kann hier nicht geöffnet werden. Bitte als JPEG oder PDF hochladen."); e.code = "bild"; throw e; }
      const f = Math.min(1, 2000 / Math.max(b.naturalWidth, b.naturalHeight)), c = document.createElement("canvas");
      c.width = Math.round(b.naturalWidth * f); c.height = Math.round(b.naturalHeight * f); c.getContext("2d").drawImage(b, 0, 0, c.width, c.height);
      return c.toDataURL("image/jpeg", 0.85).split(",")[1];
    } finally { URL.revokeObjectURL(url); }
  }
  async function auslesen(text, bilder, anbieter){
    const b64 = []; for (const b of bilder.slice(0, 4)) b64.push(await alsJpeg(b));
    const {data, error} = await sb.functions.invoke("beleg-lesen", {body: {fahrzeug: FZG, text, bilder: b64, anbieter}});
    if (!error) return data;
    let j = null; try { j = await error.context.json(); } catch {}
    const e = new Error(j?.message || "Das automatische Auslesen ist nicht erreichbar.");
    e.code = j?.code || (error.context?.status === 404 ? "not_configured" : "ki"); throw e;
  }

  async function sichern(name, data){
    const typ = {pdf: "application/pdf", csv: "text/csv", html: "text/html", json: "application/json"}[name.split(".").pop()] || "application/octet-stream";
    const datei = new File([data], name, {type: typ});
    if (matchMedia("(pointer:coarse)").matches && navigator.canShare?.({files: [datei]})) {
      try { await navigator.share({files: [datei]}); return; } catch (e) { if (e.name === "AbortError") return; }
    }
    const a = document.createElement("a"); a.href = URL.createObjectURL(datei); a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  }

  return {
    SAMMLUNGEN, laden, schreibenAlle, loeschen, belege, auslesen, sichern,
    beiAenderung(s, f){ hoerer[s] = f; },
    abgleichen(){                                   // Änderungen anderer Geräte übernehmen
      const los = async () => { if (document.hidden) return; try { if (Date.now() - linksZeit > 45 * 60_000) { await verlinken(); signatur = null; } await laden(); } catch {} };
      setInterval(los, 60_000); document.addEventListener("visibilitychange", los);
    },
  };
};
