"use strict";
// Auswertung, Belege, Kosten und Export. Wird nach der Anmeldung von anmeldung.js gestartet.
new MutationObserver(()=>{for(const c of document.querySelectorAll('.stack td:not([data-l])')){let i=0,p=c;while(p=p.previousElementSibling)i+=p.colSpan;c.dataset.l=c.closest('table').rows[0].cells[i]?.textContent||''}}).observe(document,{childList:true,subtree:true})
window.starteApp = async sb => {
/* ---------- Zustand ---------- */
const COL = {r:"rechnungen", lv:"ladevorgaenge", zk:"zusatzkosten", km:"kilometer", fk:"fahrzeugkosten"};
const S = {r:new Map(), lv:new Map(), zk:new Map(), km:new Map(), fk:new Map()};
const loaded = {r:false, lv:false, zk:false, km:false, fk:false};
const CFG = window.APP_CONFIG, FZG = CFG.fahrzeug, D = window.ladekostenDaten(sb, FZG), belege = D.belege;
const queue = [];          // Belege in Prüfung
const UST = 19;
const MON = ["Januar","Februar","März","April","Mai","Juni","Juli","August","September","Oktober","November","Dezember"];
const KATEG = ["Leasing","Versicherung","Garage","Parken","Autowäsche & Pflege","Maut & Vignette","Reifen","Wartung","Digitale Dienste","Zubehör","Kfz-Steuer","Sonstiges"];

/* ---------- Hilfen ---------- */
const $ = s => document.querySelector(s);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const nf = d => new Intl.NumberFormat("de-DE",{minimumFractionDigits:d,maximumFractionDigits:d});
const num = (x,d=1) => x==null||!isFinite(x) ? "–" : nf(d).format(x);
const eur = (x,d=2) => x==null||!isFinite(x) ? "–" : nf(d).format(x)+" €";
const r2 = x => Math.round((x+Number.EPSILON)*100)/100;
const netto = (b,u=UST) => b/(1+u/100);
const mName = m => { const [j,mo]=m.split("-"); return MON[+mo-1]+" "+j; };
const mPlus = (m,n) => { const [j,mo]=m.split("-").map(Number); const t=j*12+mo-1+n; return `${Math.floor(t/12)}-${String(t%12+1).padStart(2,"0")}`; };
const dDe = d => d ? d.split("-").reverse().join(".") : "";
const zahl = v => { if (typeof v==="number") return v; let s=String(v??"").replace(/[^\d,.\-]/g,""); if(s.includes(",")&&s.includes(".")) s=s.replace(/\./g,"").replace(",","."); else s=s.replace(",","."); const n=parseFloat(s); return isFinite(n)?n:null; };
const heute = () => { const d=new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; };
const slug = s => String(s||"").replace(/[^A-Za-z0-9_-]+/g,"-").replace(/^-+|-+$/g,"").slice(0,60) || "x";
const neueId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2,7);
function toast(t){ const el=$("#toast"); el.textContent=t; el.hidden=false; clearTimeout(toast.t); toast.t=setTimeout(()=>el.hidden=true,3800); }
function art(o){ return o.ort && o.ort.includes(" – ") ? o.ort.split(" – ")[0] : null; }

/* ---------- Auswertung ---------- */
function agg(){ return {n:0,kwh:0,kosten:0,zusatz:0,preise:[]}; }
function kz(a,km){
  const s=a.kosten+a.zusatz;
  const k={n:a.n,kwh:a.kwh,kosten:a.kosten,zusatz:a.zusatz,summe:s,
    preis:a.kwh?a.kosten/a.kwh:null, eff:a.kwh?s/a.kwh:null,
    min:a.preise.length?Math.min(...a.preise):null, max:a.preise.length?Math.max(...a.preise):null,
    mittel:a.preise.length?a.preise.reduce((x,y)=>x+y,0)/a.preise.length:null,
    kwhVg:a.n?a.kwh/a.n:null, km:km||null};
  k.kwh100 = km&&a.kwh ? a.kwh/km*100 : null; k.eur100 = km ? s/km*100 : null;
  return k;
}
function kmJeMonat(){
  const rows=[...S.km.values()].sort((a,b)=>a.monat<b.monat?-1:1); const out={}; let last=null;
  for(const k of rows){ if(k.km!=null&&k.km!=="") out[k.monat]=+k.km; else if(k.stand!=null&&last!=null) out[k.monat]=k.stand-last; if(k.stand!=null) last=+k.stand; }
  return out;
}
function fkJeMonat(monate, alsNetto){
  const e={}; monate.forEach(m=>e[m]={});
  for(const k of S.fk.values()){
    let anteil, betr;
    if(k.intervall==="einmalig"){ const n=Math.max(1,+k.verteilen||1); betr=[...Array(n)].map((_,i)=>mPlus(k.von,i)); anteil=k.betrag/n; }
    else { anteil=k.betrag/(k.intervall==="jaehrlich"?12:1); betr=monate.filter(m=>m>=k.von&&(!k.bis||m<=k.bis)); }
    if(alsNetto) anteil=netto(anteil,k.ust??UST);
    for(const m of betr) if(e[m]) e[m][k.kategorie]=(e[m][k.kategorie]||0)+anteil;
  }
  return e;
}
function auswerten(){
  const j=$("#jahr").value, inJ = s => j==="alle" || String(s).startsWith(j);
  const lv=[...S.lv.values()].filter(v=>inJ(v.datum)).sort((a,b)=>(a.datum+(a.uhrzeit||""))<(b.datum+(b.uhrzeit||""))?-1:1);
  const zk=[...S.zk.values()].filter(z=>inJ(z.monat));
  const kmAll=kmJeMonat(), km={}; for(const m in kmAll) if(inJ(m)) km[m]=kmAll[m];
  const mon={}, ma={}, an={}, cpo={}, ges=agg();
  const add=(a,kwh,k,p)=>{a.n++;a.kwh+=kwh;a.kosten+=k;a.preise.push(p);};
  for(const v of lv){
    const m=v.datum.slice(0,7), p=v.kosten/v.kwh;
    mon[m]??=agg(); ma[m]??={}; ma[m][v.anbieter]??=agg(); an[v.anbieter]??=agg();
    const c=art(v)||v.anbieter; cpo[c]??=agg();
    [mon[m],ma[m][v.anbieter],an[v.anbieter],cpo[c],ges].forEach(a=>add(a,v.kwh,v.kosten,p));
  }
  for(const z of zk){ mon[z.monat]??=agg(); ma[z.monat]??={}; ma[z.monat][z.anbieter]??=agg(); an[z.anbieter]??=agg();
    [mon[z.monat],ma[z.monat][z.anbieter],an[z.anbieter],ges].forEach(a=>a.zusatz+=z.betrag); }
  for(const m in km) if(km[m]) mon[m]??=agg();
  const monate=Object.keys(mon).sort();
  const kmSum=monate.reduce((s,m)=>s+(km[m]||0),0)||null;
  const gk=(alsN)=>{
    const fk=fkJeMonat(monate,alsN), kat=[...new Set(monate.flatMap(m=>Object.keys(fk[m])))].sort();
    const su={laden:0,fix:{},gesamt:0,km:0}; kat.forEach(c=>su.fix[c]=0);
    const zeilen=monate.map(m=>{ const k=kz(mon[m]); const laden=alsN?netto(k.summe):k.summe;
      const fix={}; kat.forEach(c=>{fix[c]=fk[m][c]||0; su.fix[c]+=fix[c];});
      const g=laden+Object.values(fix).reduce((a,b)=>a+b,0); su.laden+=laden; su.gesamt+=g; if(km[m]) su.km+=km[m];
      return {monat:m,laden,fix,gesamt:g,km:km[m]||null,ekm:km[m]?g/km[m]:null}; });
    su.ekm=su.km?su.gesamt/su.km:null;
    return {zeilen,kat,su};
  };
  return {lv,zk,km,mon,ma,an,cpo,ges,monate,kmSum,brutto:gk(false),netto:gk(true),hatFk:S.fk.size>0};
}

/* ---------- Rendering ---------- */
function tabelle(kopf, zeilen, opt={}){
  return `<div class="tab"><table class="${opt.stack?"stack":""}"><thead><tr>${kopf.map((h,i)=>`<th${opt.l&&opt.l.includes(i)?' class="l"':""}>${esc(h)}</th>`).join("")}</tr></thead><tbody>${
    zeilen.map(z=>`<tr${z.cls?` class="${z.cls}"`:""}>${z.c.map((c,i)=>`<td${opt.l&&opt.l.includes(i)?' class="l"':""}>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}
function gkTabelle(g){
  const kopf=["Monat","km","Laden",...g.kat,"Gesamt","€/km","€/100 km"];
  const z=g.zeilen.map(r=>({c:[esc(mName(r.monat)),num(r.km,0),eur(r.laden),...g.kat.map(c=>eur(r.fix[c])),`<b>${eur(r.gesamt)}</b>`,`<b>${eur(r.ekm,3)}</b>`,eur(r.ekm?r.ekm*100:null)]}));
  const s=g.su; z.push({cls:"sum",c:["Gesamt",num(s.km,0),eur(s.laden),...g.kat.map(c=>eur(s.fix[c])),eur(s.gesamt),eur(s.ekm,3),eur(s.ekm?s.ekm*100:null)]});
  return tabelle(kopf,z,{stack:true});
}
function bars(items, fmt, cls=""){
  const max=Math.max(...items.map(i=>i.v||0))||1;
  return `<div class="bars">${items.map(i=>`<div class="bar"><span>${esc(i.k)}</span><i class="${cls}" style="width:${Math.max(2,(i.v||0)/max*100).toFixed(1)}%"></i><em>${fmt(i.v)}</em></div>`).join("")}</div>`;
}
function leer(text){ return `<div class="empty"><b>Noch keine Daten.</b><p>${text}</p><p><a class="btn" href="#belege">Belege hochladen</a></p></div>`; }

function renderUebersicht(A){
  const el=$("#v-uebersicht");
  if(!A.lv.length && !A.zk.length){ el.innerHTML=`<h1>Kosten je Kilometer</h1>`+leer("Lade die ersten Rechnungen und das Fahrtenbuch hoch – die Auswertung erscheint dann hier."); return; }
  const g=kz(A.ges,A.kmSum), b=A.brutto.su, n=A.netto.su;
  const zr=`${mName(A.monate[0])} – ${mName(A.monate.at(-1))}`;
  const titel = A.hatFk && n.ekm ? `Das Auto kostet ${eur(n.ekm,2)} netto je Kilometer` : `Laden kostet ${eur(g.eff,3)} je kWh`;
  el.innerHTML=`<h1>${esc(titel)}</h1><p class="sub">${esc(zr)} · ${num(A.kmSum,0)} km · alle Fahrzeugkosten${A.hatFk?"":" (noch ohne Fixkosten)"}</p>
  <div class="kpis">
   ${A.hatFk?`<div class="kpi hl"><b>${eur(n.ekm,3)}</b><span>je km netto</span></div><div class="kpi"><b>${eur(b.ekm,3)}</b><span>je km brutto</span></div>`:""}
   <div class="kpi"><b>${num(A.kmSum,0)}</b><span>Kilometer</span></div>
   <div class="kpi"><b>${eur(g.eff,3)}</b><span>Ø je kWh inkl. Gebühren</span></div>
   <div class="kpi"><b>${num(g.kwh100,1)}</b><span>kWh je 100 km</span></div>
   <div class="kpi"><b>${eur(A.hatFk?b.gesamt:g.summe,0)}</b><span>${A.hatFk?"Gesamtkosten brutto":"Ladekosten brutto"}</span></div>
  </div>
  ${A.hatFk?`<div class="split"><div><h2>Kosten je km netto je Monat</h2>${bars(A.netto.zeilen.map(z=>({k:mName(z.monat),v:z.ekm})),v=>eur(v,3))}</div>
  <div><h2>Wofür das Geld ausgegeben wird</h2>${bars([{k:"Laden",v:b.laden},...A.brutto.kat.map(c=>({k:c,v:b.fix[c]}))].sort((x,y)=>y.v-x.v),v=>`${num(v/b.gesamt*100,0)} %`,"c")}</div></div>
  <h2>Tatsächliche Fahrzeugkosten netto (ohne Vorsteuer)</h2>${gkTabelle(A.netto)}
  <p class="note">Netto = brutto abzüglich der enthaltenen, als Vorsteuer abziehbaren Umsatzsteuer. Posten ohne Umsatzsteuer (z. B. Versicherung, private Garagenmiete) bleiben gleich.</p>
  <h2>Tatsächliche Fahrzeugkosten brutto</h2>${gkTabelle(A.brutto)}
  <p class="note">Jahreskosten mit 1/12 je Monat; einmalige Posten im Rechnungsmonat oder über die angegebene Zahl von Monaten verteilt.</p>`
  : `<p class="note">Trage unter „Kosten &amp; km“ Leasing, Versicherung, Garage usw. ein, dann erscheinen hier die tatsächlichen Kosten je Kilometer.</p>`}`;
}

function renderLaden(A){
  const el=$("#v-laden");
  if(!A.lv.length && !A.zk.length){ el.innerHTML=`<h1>Laden</h1>`+leer("Noch keine Ladevorgänge erfasst."); return; }
  const g=kz(A.ges,A.kmSum);
  const monZ=A.monate.map(m=>{const k=kz(A.mon[m],A.km[m]); return {c:[esc(mName(m)),num(k.km,0),k.n,num(k.kwh,1),eur(k.summe),eur(k.preis,3),`<b>${eur(k.eff,3)}</b>`,num(k.kwh100,1),eur(k.eur100)]};});
  monZ.push({cls:"sum",c:["Gesamt",num(A.kmSum,0),g.n,num(g.kwh,1),eur(g.summe),eur(g.preis,3),eur(g.eff,3),num(g.kwh100,1),eur(g.eur100)]});
  const anS=Object.entries(A.an).map(([n,a])=>[n,kz(a)]).sort((x,y)=>(x[1].eff??9)-(y[1].eff??9));
  const cpoS=Object.entries(A.cpo).map(([n,a])=>[n,kz(a)]).sort((x,y)=>(x[1].eff??9)-(y[1].eff??9));
  const anbBest=anS[0];
  el.innerHTML=`<h1>${anbBest?esc(`Am günstigsten lädst du mit ${anbBest[0]}`):"Laden"}</h1>
  <p class="sub">${g.n} Ladevorgänge · ${num(g.kwh,1)} kWh · ${eur(g.summe)} · Ø ${eur(g.eff,3)} je kWh inkl. Gebühren</p>
  <h2>Je Ladeanbieter</h2>${bars(anS.map(([n,k])=>({k:n,v:k.eff})),v=>eur(v,3))}
  ${tabelle(["Anbieter","Vorgänge","kWh","Ladekosten","Gebühren","Ø €/kWh","Ø je Vorgang","günstigster","teuerster"],
    anS.map(([n,k])=>({c:[esc(n),k.n,num(k.kwh,1),eur(k.kosten),k.zusatz?eur(k.zusatz):"–",`<b>${eur(k.eff,3)}</b>`,eur(k.mittel,3),eur(k.min,3),eur(k.max,3)]})),{stack:true})}
  <p class="note">Ø €/kWh = (Ladekosten + Gebühren) ÷ kWh. „Ø je Vorgang“ = einfacher Mittelwert der Einzelpreise.</p>
  <h2>Monatsübersicht</h2>${tabelle(["Monat","km","Vorgänge","kWh","Kosten","Ø €/kWh","inkl. Gebühren","kWh/100 km","€/100 km"],monZ,{stack:true})}
  <h2>Je Säulenbetreiber</h2>
  ${tabelle(["Betreiber","Vorgänge","kWh","Kosten","Ø €/kWh"],cpoS.map(([n,k])=>({c:[esc(n),k.n,num(k.kwh,1),eur(k.kosten),`<b>${eur(k.preis,3)}</b>`]})),{stack:true})}
  <p class="note">Betreiber der Ladesäule, unabhängig davon, über welche Karte abgerechnet wurde (ohne Grundgebühren).</p>
  <h2>Je Monat und Anbieter</h2>
  ${A.monate.filter(m=>A.ma[m]).map(m=>`<h3>${esc(mName(m))}${A.km[m]?` · ${num(A.km[m],0)} km`:""}</h3>`+
    tabelle(["Anbieter","Vorgänge","kWh","Kosten","Ø €/kWh"],Object.entries(A.ma[m]).map(([n,a])=>{const k=kz(a);return {c:[esc(n),k.n,num(k.kwh,1),eur(k.summe),`<b>${eur(k.eff,3)}</b>`]};}),{stack:true})+
    `<details><summary>Einzelne Ladevorgänge (${A.lv.filter(v=>v.datum.startsWith(m)).length})</summary>${
      tabelle(["Datum","Anbieter","Ort","Art","kWh","Kosten","€/kWh",""],A.lv.filter(v=>v.datum.startsWith(m)).map(v=>({c:[
        `${dDe(v.datum)} ${esc(v.uhrzeit||"")}`,esc(v.anbieter),`<span style="white-space:normal">${esc(v.ort)}</span>`,esc(v.art),num(v.kwh,2),eur(v.kosten),eur(v.kosten/v.kwh,3),
        `<button class="mini" data-edit-lv="${esc(v._id)}">Bearbeiten</button>`]})),{stack:true,l:[1,2]})}</details>`).join("")}`;
}

function renderBelege(){
  const f2=$("#f-km2"), kmS=[...S.km.values()].filter(k=>k.stand!=null).sort((a,b)=>a.monat<b.monat?-1:1), last=kmS.at(-1);
  if(!f2.contains(document.activeElement)){ if(!f2.elements.monat.value) f2.elements.monat.value=heute().slice(0,7); }
  $("#km-letzt").textContent = last ? `Zuletzt erfasst: ${num(last.stand,0)} km Ende ${mName(last.monat)}.` : "Noch kein Kilometerstand erfasst.";
  const fp=datenPruefung(), pe=$("#pruefung");
  pe.innerHTML=`<div class="pr${fp.length?" pr-block":" pr-ok"}"><b>Plausibilitätsprüfung des Bestands: ${fp.length?`${fp.length} Auffälligkeit${fp.length>1?"en":""}`:"keine doppelten Belege, alle Rechnungssummen stimmen"}</b>${fp.length?`<ul>${fp.map(t=>`<li>${esc(t)}</li>`).join("")}</ul>`:""}</div>`;
  const el=$("#belegliste");
  const r=[...S.r.values()].sort((a,b)=>(b.datum||"")<(a.datum||"")?-1:1);
  const fb=[...S.km.values()].filter(k=>k.asset), fk=[...S.fk.values()].filter(k=>k.asset);
  if(!r.length&&!fb.length&&!fk.length){ el.innerHTML=`<p class="note">Noch keine Belege.</p>`; return; }
  const lvN=id=>[...S.lv.values()].filter(v=>v.rechnung===id), zkN=id=>[...S.zk.values()].filter(v=>v.rechnung===id);
  const link=a=>a?`<a href="${esc(belege.link(a)||"")}" target="_blank" rel="noopener noreferrer"${belege.link(a)?"":" hidden"}>Öffnen</a>${belege.link(a)?"":"fehlt"}`:"–";
  el.innerHTML=tabelle(["Datum","Anbieter","Rechnung","Vorgänge","kWh","Betrag","Beleg",""],
    r.map(x=>{const l=lvN(x._id); return {c:[dDe(x.datum),esc(x.anbieter),esc(x.nummer||"–"),l.length,num(l.reduce((s,v)=>s+v.kwh,0),1),eur(x.gesamt),link(x.asset),
      `<button class="mini del" data-del-r="${esc(x._id)}">Löschen</button>`]};}),{stack:true,l:[1,2]})+
    (fb.length?`<h3>Fahrtenbuch</h3>`+tabelle(["Monat","Kilometerstand","Beleg"],fb.sort((a,b)=>a.monat<b.monat?-1:1).map(k=>({c:[esc(mName(k.monat)),num(k.stand,0),link(k.asset)]})),{stack:true}):"")+
    (fk.length?`<h3>Fahrzeugbelege</h3>`+tabelle(["Kostenart","Bezeichnung","Betrag","Beleg"],fk.map(k=>({c:[esc(k.kategorie),esc(k.bezeichnung),eur(k.betrag),link(k.asset)]})),{stack:true,l:[1]}):"");
}

function optionen(arr,sel){ return arr.map(o=>{const [v,t]=Array.isArray(o)?o:[o,o];return `<option value="${esc(v)}"${String(v)===String(sel)?" selected":""}>${esc(t)}</option>`;}).join(""); }
function anbieterListe(){ return [...new Set([...S.lv.values()].map(v=>v.anbieter).concat([...S.r.values()].map(r=>r.anbieter)))].filter(Boolean).sort(); }

function renderKosten(A){
  const el=$("#v-kosten");
  const fk=[...S.fk.values()].sort((a,b)=>a.kategorie<b.kategorie?-1:1);
  const kmR=[...S.km.values()].sort((a,b)=>a.monat<b.monat?-1:1), kmB=kmJeMonat();
  const ansatz=k=>k.intervall==="einmalig"?k.betrag/Math.max(1,+k.verteilen||1):k.intervall==="jaehrlich"?k.betrag/12:k.betrag;
  const iv={monatlich:"monatlich",jaehrlich:"jährlich",einmalig:"einmalig"};
  el.innerHTML=`<h1>Fahrzeugkosten und Kilometer</h1><p class="sub">Leasing, Versicherung, Garage, Reifen, Werkstatt … und die Kilometerstände. Neue Belege kannst du auch unter „Belege“ hochladen.</p>
  <h2>Kostenpositionen</h2>
  ${fk.length?tabelle(["Kostenart","Bezeichnung","Betrag brutto","Intervall","Zeitraum","USt","je Monat brutto","je Monat netto",""],
    fk.map(k=>({c:[esc(k.kategorie),`<span style="white-space:normal">${esc(k.bezeichnung)}</span>`,eur(k.betrag),esc(iv[k.intervall]+(k.intervall==="einmalig"&&k.verteilen>1?`, ${k.verteilen} Mon.`:"")),
      esc(mName(k.von)+(k.intervall==="einmalig"?"":(k.bis?" – "+mName(k.bis):" – laufend"))),num(k.ust??UST,0)+" %",eur(ansatz(k)),eur(netto(ansatz(k),k.ust??UST)),
      `<button class="mini" data-edit-fk="${esc(k._id)}">Bearbeiten</button> <button class="mini del" data-del-fk="${esc(k._id)}">Löschen</button>`]})),{stack:true,l:[0,1,3,4]}):`<p class="note">Noch keine Kostenpositionen.</p>`}
  <form class="form" id="f-fk"><input type="hidden" name="id">
    <label>Kostenart<input name="kategorie" list="kat-l" required placeholder="z. B. Leasing"><datalist id="kat-l">${optionen(KATEG)}</datalist></label>
    <label class="full" style="grid-column:span 2">Bezeichnung<input name="bezeichnung" placeholder="z. B. Leasingrate"></label>
    <label>Betrag brutto (€)<input name="betrag" inputmode="decimal" required></label>
    <label>Intervall<select name="intervall">${optionen([["monatlich","monatlich"],["jaehrlich","jährlich (1/12 je Monat)"],["einmalig","einmalig"]])}</select></label>
    <label>ab Monat<input name="von" type="month" required></label>
    <label>bis Monat (optional)<input name="bis" type="month"></label>
    <label>verteilen auf Monate<input name="verteilen" type="number" min="1" value="1"></label>
    <label>enthaltene USt %<select name="ust">${optionen([["19","19 % (abziehbar)"],["7","7 %"],["0","0 % (keine USt)"]],19)}</select></label>
    <label class="full">Notiz<input name="notiz"></label>
    <div class="row full"><button class="pri" type="submit">Kostenposition speichern</button><button type="reset">Leeren</button></div>
  </form>
  <h2>Kilometer</h2>
  ${kmR.length?tabelle(["Monat","Kilometerstand Monatsende","gefahrene km","Notiz",""],kmR.map(k=>({c:[esc(mName(k.monat)),num(k.stand,0),num(kmB[k.monat],0),`<span style="white-space:normal">${esc(k.notiz)}</span>`,
    `<button class="mini" data-edit-km="${esc(k._id)}">Bearbeiten</button> <button class="mini del" data-del-km="${esc(k._id)}">Löschen</button>`]})),{stack:true,l:[3]}):`<p class="note">Noch keine Kilometer erfasst.</p>`}
  <form class="form" id="f-km">
    <label>Monat<input name="monat" type="month" required></label>
    <label>Kilometerstand am Monatsende<input name="stand" inputmode="numeric"></label>
    <label>oder gefahrene km im Monat<input name="km" inputmode="numeric"></label>
    <label class="full">Notiz<input name="notiz"></label>
    <div class="row full"><button class="pri" type="submit">Kilometer speichern</button></div>
  </form>
  <h2>Ladevorgang manuell erfassen</h2>
  <p class="note">Für Laden ohne Rechnung, z. B. an der Wallbox zu Hause – oder zum Korrigieren eines Ladevorgangs (unter „Laden“ auf „Bearbeiten“ tippen).</p>
  <form class="form" id="f-lv"><input type="hidden" name="id">
    <label>Datum<input name="datum" type="date" required></label>
    <label>Uhrzeit<input name="uhrzeit" type="time"></label>
    <label>Anbieter<input name="anbieter" list="anb-l" required placeholder="z. B. Wallbox zu Hause"><datalist id="anb-l">${optionen(anbieterListe())}</datalist></label>
    <label>Art<select name="art">${optionen(["DC","HPC","AC","Wallbox"])}</select></label>
    <label>kWh<input name="kwh" inputmode="decimal" required></label>
    <label>Kosten brutto (€)<input name="kosten" inputmode="decimal" placeholder="oder Preis je kWh"></label>
    <label>Preis je kWh (€)<input name="preis" inputmode="decimal"></label>
    <label class="full">Ort / Säulenbetreiber<input name="ort" placeholder="Betreiber – Adresse"></label>
    <div class="row full"><button class="pri" type="submit">Ladevorgang speichern</button><button type="reset">Leeren</button><button type="button" class="del" id="lv-del" hidden>Ladevorgang löschen</button></div>
  </form>`;
}

function renderExport(A){
  const el=$("#v-export");
  el.innerHTML=`<h1>Berichte exportieren</h1><p class="sub">Für den gewählten Zeitraum oben rechts. Dateien landen in deinen Downloads bzw. im Teilen-Menü (iPhone/iPad).</p>
  <div class="card"><h3>PDF-Berichte</h3><div class="row">
    <button class="pri" data-x="pdf-km">Kosten je km (PDF)</button>
    <button data-x="pdf-laden">Ladekostenbericht (PDF)</button>
    <button data-x="html">Gesamtbericht (HTML)</button></div></div>
  <div class="card"><h3>Tabellen für Excel / Numbers</h3><div class="row">
    <button data-x="csv-lv">Alle Ladevorgänge (CSV)</button>
    <label style="flex:0 0 190px">Monat<select id="x-monat">${optionen(A.monate.slice().reverse().map(m=>[m,mName(m)]))}</select></label>
    <button data-x="csv-monat">Monatsaufstellung (CSV)</button></div></div>
  <div class="card"><h3>Datensicherung</h3><p class="note">„Vollsicherung“ enthält alle Daten und Belege, „Nur Daten“ ist kleiner. Mit „Sicherung einspielen“ lassen sich die Daten wiederherstellen (vorhandene Einträge mit gleicher ID werden überschrieben).</p>
  <div class="row"><button data-x="json-voll">Vollsicherung mit Belegen</button>
  <button data-x="json">Nur Daten</button>
  <label class="btn" for="restore">Sicherung einspielen</label><input type="file" id="restore" accept="application/json,.json" hidden></div></div>
  <p class="note" id="x-status"></p>`;
}

function render(){
  const jSel=$("#jahr"), jahre=[...new Set([...S.lv.values()].map(v=>v.datum.slice(0,4)))].sort().reverse(), cur=jSel.value;
  jSel.innerHTML=`<option value="alle">Alle Jahre</option>`+optionen(jahre,cur); jSel.value=jahre.includes(cur)||cur==="alle"?cur:"alle";
  if(!Object.values(loaded).every(Boolean)) return;
  const A=auswerten();
  const aktiv=document.activeElement, inForm=aktiv&&aktiv.closest&&aktiv.closest("form");
  renderUebersicht(A); renderLaden(A); renderBelege();
  if(!inForm||!inForm.closest("#v-kosten")) renderKosten(A);
  if(!inForm||!inForm.closest("#v-export")) renderExport(A);
  renderQueue();
}

/* ---------- Routing ---------- */
function route(){
  const v=(location.hash||"#uebersicht").slice(1), ok=["uebersicht","laden","belege","kosten","export"].includes(v)?v:"uebersicht";
  for(const s of document.querySelectorAll("section[id^=v-]")) s.hidden = s.id!=="v-"+ok;
  for(const a of document.querySelectorAll("#nav a")) a.toggleAttribute("aria-current", a.getAttribute("href")==="#"+ok);
}
addEventListener("hashchange",()=>{route();scrollTo(0,0);}); route();
$("#jahr").addEventListener("change",render);

/* ---------- Datenbank ---------- */
const schreiben = (col,id,data) => D.schreibenAlle([[col,id,data]]);
const loeschen = (col,id) => D.loeschen(col,[id]);
async function abonnieren(){
  for(const k of Object.keys(COL)) D.beiAenderung(COL[k], rows=>{ S[k]=new Map(rows.map(x=>[x._id,x])); loaded[k]=true; render(); });
  try{ await D.laden(); D.abgleichen(); }
  catch(e){ $("#v-uebersicht").innerHTML=`<h1>Kosten je Kilometer</h1><div class="empty"><b>Daten nicht erreichbar.</b><p>Bitte Internetverbindung prüfen und die App neu laden.</p></div>`; }
}

/* ---------- PDF-Text ---------- */
async function pdfText(buf){
  const pdf=await pdfjsLib.getDocument({data:buf,isEvalSupported:false}).promise; let out="";
  for(let p=1;p<=Math.min(pdf.numPages,12);p++){
    const page=await pdf.getPage(p), tc=await page.getTextContent(), zeilen=[];
    for(const it of tc.items){ if(!it.str.trim()) continue; const y=Math.round(it.transform[5]), x=it.transform[4];
      let z=zeilen.find(z=>Math.abs(z.y-y)<3); if(!z){z={y,items:[]};zeilen.push(z);} z.items.push({x,s:it.str}); }
    zeilen.sort((a,b)=>b.y-a.y);
    out+=`\n--- Seite ${p} ---\n`+zeilen.map(z=>z.items.sort((a,b)=>a.x-b.x).map(i=>i.s).join("  ")).join("\n");
  }
  return {text:out, pdf};
}
async function pdfBilder(pdf,max=3){
  const bl=[];
  for(let p=1;p<=Math.min(pdf.numPages,max);p++){ const page=await pdf.getPage(p), vp=page.getViewport({scale:1.6}), c=document.createElement("canvas");
    c.width=vp.width; c.height=vp.height; await page.render({canvasContext:c.getContext("2d"),viewport:vp}).promise;
    bl.push(await new Promise(r=>c.toBlob(r,"image/jpeg",0.85))); }
  return bl;
}
async function sha256(buf){ const h=await crypto.subtle.digest("SHA-256",buf); return [...new Uint8Array(h)].map(b=>b.toString(16).padStart(2,"0")).join(""); }

/* ---------- KI-Auslesen ---------- */
function utcZuBerlin(datum,zeit){
  if(!datum||!zeit) return {datum,zeit};
  const [j,m,d]=datum.split("-").map(Number), [h,mi]=zeit.split(":").map(Number);
  const t=new Date(Date.UTC(j,m-1,d,h,mi)), p=Object.fromEntries(new Intl.DateTimeFormat("de-DE",{timeZone:"Europe/Berlin",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false}).formatToParts(t).map(x=>[x.type,x.value]));
  return {datum:`${p.year}-${p.month}-${p.day}`,zeit:`${p.hour}:${p.minute}`};
}
function normalisieren(j){
  const typ=j.typ||"unbekannt", o={typ,hinweis:j.hinweis||""};
  if(typ==="ladung"||typ==="unbekannt"){
    const f=j.betraege_netto?1+UST/100:1;
    o.anbieter=j.anbieter||""; o.nummer=String(j.rechnungsnummer||"").replace(/\s+/g,""); o.datum=j.rechnungsdatum||""; o.gesamt=zahl(j.gesamt_brutto);
    o.lv=(j.ladevorgaenge||[]).map(v=>{ let {datum,zeit}= j.zeiten_utc?utcZuBerlin(v.datum,v.uhrzeit):{datum:v.datum,zeit:v.uhrzeit};
      return {datum:datum||"",uhrzeit:zeit||"",ort:(v.betreiber?v.betreiber+" – ":"")+(v.ort||""),art:v.art||"",kwh:zahl(v.kwh),kosten:r2((zahl(v.betrag)||0)*f),notiz:j.betraege_netto?`netto ${v.betrag}`:""}; });
    o.zk=(j.zusatzkosten||[]).filter(z=>zahl(z.betrag)).map(z=>({monat:z.monat||"",art:z.art||"Gebühr",betrag:r2(zahl(z.betrag)*f)}));
    if(o.gesamt!=null&&j.betraege_netto&&o.lv.length){ const d=r2(o.gesamt-summe(o)); if(Math.abs(d)<=0.05&&d!==0) o.lv.at(-1).kosten=r2(o.lv.at(-1).kosten+d); }
  }
  if(typ==="fahrtenbuch"){ const f=j.fahrtenbuch||{}; o.monat=f.monat||""; o.stand=zahl(f.km_stand_ende); o.kmGes=zahl(f.km_gesamt); }
  if(typ==="fahrzeugkosten"){ const f=j.fahrzeugkosten||{}; Object.assign(o,{kategorie:f.kategorie||"Sonstiges",bezeichnung:f.bezeichnung||"",betrag:zahl(f.betrag_brutto),
    intervall:["monatlich","jaehrlich","einmalig"].includes(f.intervall)?f.intervall:"einmalig",von:f.monat||"",verteilen:Math.max(1,parseInt(f.verteilen_monate)||1),ust:f.ust_satz??19,belegnr:String(f.belegnummer||"").trim(),belegdatum:f.belegdatum||""}); }
  return o;
}
const summe=o=>r2((o.lv||[]).reduce((s,v)=>s+(+v.kosten||0),0)+(o.zk||[]).reduce((s,z)=>s+(+z.betrag||0),0));

/* ---------- Plausibilitätsprüfung (Duplikate) ---------- */
const gleich=(a,b,t=0.005)=>a!=null&&b!=null&&a!==""&&b!==""&&Math.abs(+a-+b)<=t;
const normNr=s=>String(s||"").replace(/[^A-Za-z0-9]/g,"").toUpperCase();
const rText=r=>`${r.anbieter} Nr. ${r.nummer||"–"} vom ${dDe(r.datum)}`;
const fkText=k=>`${k.kategorie} „${k.bezeichnung||"–"}“ ${eur(k.betrag)}${k.belegdatum?" vom "+dDe(k.belegdatum):" ("+mName(k.von)+")"}`;
function alleSha(){ return [...S.r.values(),...S.km.values(),...S.fk.values()].filter(x=>x.sha256); }
function lvDuplikat(v,ausserRechnung,ausserId){
  return [...S.lv.values()].find(x=>x._id!==ausserId&&(ausserRechnung==null||x.rechnung!==ausserRechnung)&&x.datum===v.datum&&gleich(x.kwh,zahl(v.kwh),0.01)&&
    (!x.uhrzeit||!v.uhrzeit||Math.abs(minuten(x.uhrzeit)-minuten(v.uhrzeit))<=90));
}
const minuten=t=>{const [h,m]=String(t).split(":").map(Number);return h*60+(m||0);};
function fkDuplikat(k,ausserId){
  const nr=normNr(k.belegnr);
  return [...S.fk.values()].find(x=>x._id!==ausserId&&(
    (nr&&normNr(x.belegnr)===nr&&normNr(x.kategorie)===normNr(k.kategorie)) ||
    (gleich(x.betrag,zahl(k.betrag))&&x.kategorie===k.kategorie&&(k.belegdatum&&x.belegdatum?x.belegdatum===k.belegdatum:x.von===k.von))));
}
// Ergebnis: {block:[…], warn:[…], zeilen:Set(Index doppelter Ladevorgänge)}
function pruefen(q){
  const d=q.daten, block=[], warn=[], zeilen=new Set();
  const andere=queue.filter(x=>x!==q&&x.daten);
  if(q.sha){ const x=alleSha().find(x=>x.sha256===q.sha); if(x) block.push("Genau diese Datei ist bereits erfasst."); }
  if(d.typ==="ladung"||d.typ==="unbekannt"){
    const nr=normNr(d.nummer);
    if(nr){
      const r=[...S.r.values()].find(r=>normNr(r.nummer)===nr);
      if(r) block.push(`Rechnung ${d.nummer} ist bereits erfasst: ${rText(r)}.`);
      if(andere.some(x=>x.daten.typ===d.typ&&normNr(x.daten.nummer)===nr)) block.push(`Rechnung ${d.nummer} ist ein zweites Mal in dieser Liste.`);
    } else warn.push("Keine Rechnungsnummer erkannt – Duplikate lassen sich nur über Datum, Betrag und kWh erkennen.");
    if(!nr||!block.length){
      const r=[...S.r.values()].find(r=>r.anbieter===d.anbieter&&r.datum&&r.datum===d.datum&&gleich(r.gesamt,d.gesamt)&&normNr(r.nummer)!==nr);
      if(r) warn.push(`Eine Rechnung mit gleichem Anbieter, Datum und Betrag gibt es schon: ${rText(r)}.`);
    }
    (d.lv||[]).forEach((v,i)=>{
      const x=lvDuplikat(v,null,null);
      if(x){ zeilen.add(i); const r=S.r.get(x.rechnung); warn.push(`Ladevorgang ${dDe(v.datum)} mit ${num(zahl(v.kwh),2)} kWh ist bereits erfasst${r?" ("+rText(r)+")":""}.`); }
      (d.lv||[]).forEach((w,k)=>{ if(k>i&&w.datum===v.datum&&gleich(w.kwh,v.kwh,0.01)&&(w.uhrzeit||"")===(v.uhrzeit||"")){ zeilen.add(i);zeilen.add(k); warn.push(`Ladevorgang ${dDe(v.datum)} mit ${num(zahl(v.kwh),2)} kWh steht zweimal in diesem Beleg.`);} });
    });
    (d.zk||[]).forEach(z=>{
      const x=[...S.zk.values()].find(x=>x.anbieter===d.anbieter&&x.monat===z.monat&&gleich(x.betrag,zahl(z.betrag)));
      if(x) warn.push(`Gebühr ${eur(zahl(z.betrag))} für ${mName(z.monat)} bei ${d.anbieter} ist bereits erfasst („${x.art}“).`);
    });
  } else if(d.typ==="fahrtenbuch"){
    const st=zahl(d.stand);
    if(/^\d{4}-\d{2}$/.test(d.monat)){
      const alt=S.km.get(d.monat);
      if(alt&&alt.asset) warn.push(`Für ${mName(d.monat)} ist bereits ein Fahrtenbuch erfasst (Stand ${num(alt.stand,0)} km) – es würde ersetzt.`);
      else if(alt&&alt.stand!=null) warn.push(`Für ${mName(d.monat)} ist bereits ein Kilometerstand erfasst (${num(alt.stand,0)} km) – er würde ersetzt.`);
      const sorted=[...S.km.values()].filter(k=>k.stand!=null&&k.monat!==d.monat).sort((a,b)=>a.monat<b.monat?-1:1);
      const vor=sorted.filter(k=>k.monat<d.monat).at(-1), nach=sorted.find(k=>k.monat>d.monat);
      if(st!=null&&vor&&st<vor.stand) block.push(`Kilometerstand ${num(st,0)} ist kleiner als im ${mName(vor.monat)} (${num(vor.stand,0)}).`);
      if(st!=null&&nach&&st>nach.stand) block.push(`Kilometerstand ${num(st,0)} ist größer als im ${mName(nach.monat)} (${num(nach.stand,0)}).`);
      if(andere.some(x=>x.daten.typ==="fahrtenbuch"&&x.daten.monat===d.monat)) warn.push(`${mName(d.monat)} ist ein zweites Mal in dieser Liste.`);
    }
  } else if(d.typ==="fahrzeugkosten"){
    const x=fkDuplikat(d,null);
    if(x){ (normNr(d.belegnr)&&normNr(x.belegnr)===normNr(d.belegnr)?block:warn).push(`Ein gleicher Beleg ist bereits erfasst: ${fkText(x)}.`); }
    if(andere.some(o=>o.daten.typ==="fahrzeugkosten"&&o.daten.kategorie===d.kategorie&&gleich(o.daten.betrag,d.betrag)&&(o.daten.belegdatum||o.daten.von)===(d.belegdatum||d.von)))
      warn.push("Ein gleicher Beleg ist ein zweites Mal in dieser Liste.");
  }
  return {block,warn,zeilen};
}
// Prüfung des gesamten Datenbestands
function datenPruefung(){
  const f=[];
  const gruppe=(arr,key)=>{const m=new Map();for(const x of arr){const k=key(x);if(!k)continue;(m.get(k)||m.set(k,[]).get(k)).push(x);}return [...m.values()].filter(g=>g.length>1);};
  for(const g of gruppe([...S.r.values()],r=>normNr(r.nummer))) f.push(`Rechnungsnummer ${g[0].nummer} ist ${g.length}-mal erfasst (${g.map(r=>r.anbieter+" "+dDe(r.datum)).join(", ")}).`);
  for(const g of gruppe(alleSha(),x=>x.sha256)) f.push(`Dieselbe Datei ist ${g.length}-mal hinterlegt (${g.map(x=>x.dateiname||x.bezeichnung||x.monat||x.nummer).join(", ")}).`);
  const lv=[...S.lv.values()];
  lv.forEach((v,i)=>lv.slice(i+1).forEach(w=>{ if(v.datum===w.datum&&gleich(v.kwh,w.kwh,0.01)&&(!v.uhrzeit||!w.uhrzeit||Math.abs(minuten(v.uhrzeit)-minuten(w.uhrzeit))<=90))
    f.push(`Ladevorgang ${dDe(v.datum)} mit ${num(v.kwh,2)} kWh ist doppelt (${eur(v.kosten)} bei ${v.anbieter} und ${eur(w.kosten)} bei ${w.anbieter}).`); }));
  for(const g of gruppe([...S.zk.values()],z=>z.anbieter+"|"+z.monat+"|"+r2(z.betrag)+"|"+normNr(z.art))) f.push(`Gebühr „${g[0].art}“ ${eur(g[0].betrag)} (${mName(g[0].monat)}) ist ${g.length}-mal erfasst.`);
  for(const g of gruppe([...S.fk.values()],k=>k.kategorie+"|"+r2(k.betrag)+"|"+(k.belegdatum||k.von)+"|"+normNr(k.bezeichnung)+"|"+normNr(k.belegnr))) f.push(`Kostenposition ${fkText(g[0])} ist ${g.length}-mal erfasst.`);
  for(const r of S.r.values()){ if(r.gesamt==null) continue; const s=r2([...S.lv.values()].filter(v=>v.rechnung===r._id).reduce((a,v)=>a+v.kosten,0)+[...S.zk.values()].filter(z=>z.rechnung===r._id).reduce((a,z)=>a+z.betrag,0));
    if(Math.abs(s-r.gesamt)>0.02) f.push(`Rechnung ${rText(r)}: erfasste Posten ${eur(s)}, Rechnungsbetrag ${eur(r.gesamt)}.`); }
  const km=[...S.km.values()].filter(k=>k.stand!=null).sort((a,b)=>a.monat<b.monat?-1:1);
  km.forEach((k,i)=>{ if(i&&k.stand<km[i-1].stand) f.push(`Kilometerstand ${mName(k.monat)} (${num(k.stand,0)}) ist kleiner als im Vormonat (${num(km[i-1].stand,0)}).`); });
  return f;
}

async function dateienVerarbeiten(files){
  for(const file of files){
    const q={id:neueId("q"),file,name:file.name,status:"Wird gelesen …"}; queue.unshift(q); renderQueue();
    try{
      const buf=await file.arrayBuffer(); q.sha=await sha256(buf.slice(0));
      const dup=[...S.r.values(),...S.km.values(),...S.fk.values()].find(x=>x.sha256===q.sha);
      if(dup){ q.status="Diese Datei ist bereits erfasst"+(dup.dateiname?` (${dup.dateiname})`:"")+" – sie wird nicht noch einmal übernommen."; q.fertig=true; renderQueue(); continue; }
      if(queue.some(x=>x!==q&&x.sha===q.sha)){ q.status="Diese Datei ist bereits in der Liste oben."; q.fertig=true; renderQueue(); continue; }
      let text="", bilder=[];
      if(file.type==="application/pdf"||/\.pdf$/i.test(file.name)){
        const r=await pdfText(buf); text=r.text;
        if(text.replace(/\s|---.*---/g,"").length<80) bilder=await pdfBilder(r.pdf);
      } else bilder=[file];
      q.status="Claude liest den Beleg …"; renderQueue();
      const j=await D.auslesen(text,bilder,anbieterListe());
      q.daten=normalisieren(j||{}); q.status="";
    }catch(e){
      const c=e&&e.code; q.status = c==="not_configured" ? "Automatisches Auslesen ist noch nicht eingerichtet. Du kannst den Beleg von Hand erfassen." :
        c==="rate_limited" ? "Gerade zu viele Anfragen – bitte später erneut versuchen." : c==="invalid_json" ? "Claude konnte den Beleg nicht sicher auslesen." : "Fehler beim Lesen: "+(e.message||c||e);
      q.retry=c!=="not_configured"; q.hand=true;
    }
    renderQueue();
  }
}

function feld(q,pfad,wert,typ="text",extra=""){ return `<input data-q="${q.id}" data-p="${pfad}" value="${esc(wert??"")}" ${typ==="num"?'inputmode="decimal"':`type="${typ}"`} ${extra}>`; }
function renderQueue(){
  const el=$("#queue"); if(!el) return;
  el.innerHTML=queue.map(q=>{
    if(!q.daten) return `<div class="card"><h3>${esc(q.name)}</h3><p>${esc(q.status)}</p>${q.retry?`<button data-retry="${q.id}">Erneut versuchen</button> `:""}${q.hand?`<button data-hand="${q.id}">Von Hand erfassen</button> `:""}${q.fertig||q.retry||q.hand?`<button data-drop="${q.id}">Ausblenden</button>`:""}</div>`;
    const d=q.daten, P=pruefen(q);
    const typSel=`<label>Belegart<select data-q="${q.id}" data-p="typ">${optionen([["ladung","Lade-Rechnung"],["fahrtenbuch","Fahrtenbuch"],["fahrzeugkosten","Fahrzeugkosten"]],d.typ)}</select></label>`;
    let body="";
    if(d.typ==="ladung"||d.typ==="unbekannt"){
      d.lv??=[]; d.zk??=[];
      const s=summe(d), diff=d.gesamt!=null?r2(d.gesamt-s):null;
      body=`<div class="form">${typSel}<label>Anbieter${feld(q,"anbieter",d.anbieter,"text",'list="anb-l"')}</label><label>Rechnungsnr.${feld(q,"nummer",d.nummer)}</label>
      <label>Rechnungsdatum${feld(q,"datum",d.datum,"date")}</label><label>Gesamt brutto (€)${feld(q,"gesamt",d.gesamt,"num")}</label></div>
      ${d.lv.length?`<div class="tab"><table><thead><tr><th class="l">Datum</th><th class="l">Zeit</th><th class="l">Ort / Betreiber</th><th class="l">Art</th><th>kWh</th><th>Kosten brutto</th><th>€/kWh</th><th></th></tr></thead><tbody>${
        d.lv.map((v,i)=>`<tr${P.zeilen.has(i)?' class="dup"':""}><td>${feld(q,`lv.${i}.datum`,v.datum,"date")}</td><td>${feld(q,`lv.${i}.uhrzeit`,v.uhrzeit,"time")}</td><td style="min-width:16em">${feld(q,`lv.${i}.ort`,v.ort)}</td><td>${feld(q,`lv.${i}.art`,v.art)}</td><td>${feld(q,`lv.${i}.kwh`,v.kwh,"num")}</td><td>${feld(q,`lv.${i}.kosten`,v.kosten,"num")}</td><td>${eur(v.kosten/v.kwh,3)}</td><td><button class="mini del" data-rm="${q.id}" data-rmp="lv.${i}">✕</button></td></tr>`).join("")}</tbody></table></div>`:""}
      ${d.zk.length?`<h3>Gebühren</h3><div class="tab"><table><thead><tr><th class="l">Monat</th><th class="l">Art</th><th>Betrag brutto</th><th></th></tr></thead><tbody>${
        d.zk.map((z,i)=>`<tr><td>${feld(q,`zk.${i}.monat`,z.monat,"month")}</td><td style="min-width:14em">${feld(q,`zk.${i}.art`,z.art)}</td><td>${feld(q,`zk.${i}.betrag`,z.betrag,"num")}</td><td><button class="mini del" data-rm="${q.id}" data-rmp="zk.${i}">✕</button></td></tr>`).join("")}</tbody></table></div>`:""}
      <div class="row" style="margin-top:8px"><button class="mini" data-add="${q.id}" data-addp="lv">+ Ladevorgang</button><button class="mini" data-add="${q.id}" data-addp="zk">+ Gebühr</button></div>
      <p>${d.lv.length} Ladevorgänge · ${num(d.lv.reduce((x,v)=>x+(+v.kwh||0),0),2)} kWh · Summe ${eur(s)} ${diff==null?"":Math.abs(diff)<=0.02?`<span class="ok">✓ stimmt mit dem Rechnungsbetrag überein</span>`:`<span class="bad">⚠ Abweichung ${eur(diff)} zum Rechnungsbetrag</span>`}</p>`;
    } else if(d.typ==="fahrtenbuch"){
      body=`<div class="form">${typSel}<label>Monat${feld(q,"monat",d.monat,"month")}</label><label>Kilometerstand Monatsende${feld(q,"stand",d.stand,"num")}</label>
      <p class="full note">Laut Fahrtenbuch gefahren: ${num(d.kmGes,0)} km. Gespeichert wird der Kilometerstand; die gefahrenen km ergeben sich aus der Differenz zum Vormonat.</p></div>`;
    } else {
      body=`<div class="form">${typSel}<label>Kostenart${feld(q,"kategorie",d.kategorie,"text",'list="kat-l"')}</label><label class="full">Bezeichnung${feld(q,"bezeichnung",d.bezeichnung)}</label>
      <label>Betrag brutto (€)${feld(q,"betrag",d.betrag,"num")}</label>
      <label>Intervall<select data-q="${q.id}" data-p="intervall">${optionen([["monatlich","monatlich"],["jaehrlich","jährlich"],["einmalig","einmalig"]],d.intervall)}</select></label>
      <label>ab Monat${feld(q,"von",d.von,"month")}</label><label>verteilen auf Monate${feld(q,"verteilen",d.verteilen,"num")}</label>
      <label>USt %<select data-q="${q.id}" data-p="ust">${optionen([["19","19 %"],["7","7 %"],["0","0 %"]],d.ust)}</select></label>
      <label>Belegdatum${feld(q,"belegdatum",d.belegdatum,"date")}</label><label>Beleg-Nr.${feld(q,"belegnr",d.belegnr)}</label></div>`;
    }
    return `<div class="card"><div class="row"><h3 style="margin:0;margin-right:auto">${esc(q.name)}</h3><span class="tag">${esc({ladung:"Lade-Rechnung",fahrtenbuch:"Fahrtenbuch",fahrzeugkosten:"Fahrzeugkosten",unbekannt:"Unklar"}[d.typ])}</span></div>
      ${P.block.length?`<div class="pr pr-block"><b>Nicht übernehmbar – bereits erfasst oder unplausibel:</b><ul>${P.block.map(t=>`<li>${esc(t)}</li>`).join("")}</ul></div>`:""}
      ${!P.block.length&&P.warn.length?`<div class="pr"><b>Bitte prüfen – möglicherweise doppelt:</b><ul>${P.warn.map(t=>`<li>${esc(t)}</li>`).join("")}</ul>
        <label class="chk"><input type="checkbox" data-ok="${q.id}" ${q.ok?"checked":""}> Geprüft – kein Duplikat, trotzdem übernehmen</label></div>`:""}
      ${!P.block.length&&!P.warn.length?`<p class="ok">✓ Plausibilitätsprüfung: kein Duplikat gefunden</p>`:""}${d.hinweis?`<p class="note">Hinweis von Claude: ${esc(d.hinweis)}</p>`:""}${body}
      <div class="row" style="margin-top:12px"><button class="pri" data-save="${q.id}" ${q.busy||P.block.length||(P.warn.length&&!q.ok)?"disabled":""}>${q.busy?"Speichert …":"Übernehmen"}</button><button data-drop="${q.id}">Verwerfen</button></div></div>`;
  }).join("");
}
function setPfad(o,p,v){ const t=p.split("."); let x=o; while(t.length>1){ const k=t.shift(); x=x[k]; } x[t[0]]=v; }

async function speichern(q){
  const d=q.daten, P=pruefen(q);
  if(P.block.length){ toast(P.block[0]); return renderQueue(); }
  if(P.warn.length&&!q.ok){ toast("Bitte zuerst die Hinweise prüfen und bestätigen."); return renderQueue(); }
  q.busy=true; renderQueue();
  try{
    let asset=null;
    const hochladen=async()=>{ try{ asset=await belege.hochladen(q.file,belege.typ(q.name,q.file.type),q.sha); }catch(e){ toast("Beleg-Datei konnte nicht gespeichert werden ("+(e.message||"Fehler")+") – Daten werden trotzdem übernommen."); } };
    if(d.typ==="fahrtenbuch"){
      if(!/^\d{4}-\d{2}$/.test(d.monat)||zahl(d.stand)==null) throw new Error("Monat und Kilometerstand angeben");
      const alt=S.km.get(d.monat)||{};
      await hochladen();
      await schreiben(COL.km,d.monat,{monat:d.monat,stand:zahl(d.stand),km:alt.km??null,notiz:"Fahrtenbuch "+q.name,asset,sha256:q.sha});
    } else if(d.typ==="fahrzeugkosten"){
      if(zahl(d.betrag)==null||!/^\d{4}-\d{2}$/.test(d.von)) throw new Error("Betrag und Monat angeben");
      await hochladen();
      await schreiben(COL.fk,neueId("fk"),{kategorie:d.kategorie||"Sonstiges",bezeichnung:d.bezeichnung||"",betrag:zahl(d.betrag),intervall:d.intervall,von:d.von,bis:null,
        verteilen:Math.max(1,parseInt(d.verteilen)||1),ust:zahl(d.ust)??19,belegnr:d.belegnr||"",belegdatum:d.belegdatum||"",asset,sha256:q.sha,notiz:q.name});
    } else {
      if(!d.anbieter) throw new Error("Anbieter angeben");
      for(const v of d.lv) if(!/^\d{4}-\d{2}-\d{2}$/.test(v.datum)||!(zahl(v.kwh)>0)||zahl(v.kosten)==null) throw new Error("Jeder Ladevorgang braucht Datum, kWh und Kosten");
      for(const z of d.zk) if(!/^\d{4}-\d{2}$/.test(z.monat)||zahl(z.betrag)==null) throw new Error("Jede Gebühr braucht Monat und Betrag");
      const rid=`r-${slug(d.anbieter)}-${slug(d.nummer||q.sha.slice(0,10))}`;
      await hochladen();
      await D.schreibenAlle([
        [COL.r,rid,{anbieter:d.anbieter,nummer:d.nummer||"",datum:d.datum||"",gesamt:zahl(d.gesamt),asset,sha256:q.sha,dateiname:q.name,notiz:d.hinweis||"",erfasst:heute()}],
        ...d.lv.map((v,i)=>[COL.lv,`${rid}-lv${i}`,{rechnung:rid,anbieter:d.anbieter,datum:v.datum,uhrzeit:v.uhrzeit||"",ort:v.ort||"",art:v.art||"",kwh:zahl(v.kwh),kosten:zahl(v.kosten),notiz:v.notiz||""}]),
        ...d.zk.map((z,i)=>[COL.zk,`${rid}-zk${i}`,{rechnung:rid,anbieter:d.anbieter,monat:z.monat,art:z.art,betrag:zahl(z.betrag)}])]);
    }
    queue.splice(queue.indexOf(q),1); toast("Übernommen: "+q.name);
  }catch(e){ q.busy=false; toast(e.message||"Speichern fehlgeschlagen"); }
  renderQueue();
}

/* ---------- Ereignisse ---------- */
document.addEventListener("input",e=>{
  const t=e.target; if(!t.dataset.q) return; const q=queue.find(x=>x.id===t.dataset.q); if(!q) return;
  const p=t.dataset.p, numF=/(kwh|kosten|betrag|gesamt|stand|verteilen)$/.test(p);
  setPfad(q.daten,p,numF?zahl(t.value):t.value);
  if(p==="typ") renderQueue();
});
document.addEventListener("change",e=>{ const t=e.target;
  if(t.dataset.ok){ const q=queue.find(x=>x.id===t.dataset.ok); if(q){ q.ok=t.checked; renderQueue(); } return; }
  if(t.dataset.q){ const q=queue.find(x=>x.id===t.dataset.q); if(q) q.ok=false; renderQueue(); } });
document.addEventListener("click",async e=>{
  const b=e.target.closest("button"); if(!b) return;
  const ds=b.dataset, q=queue.find(x=>x.id===(ds.save||ds.drop||ds.retry||ds.rm||ds.add||ds.hand));
  if(ds.save&&q) return speichern(q);
  if(ds.drop&&q){ queue.splice(queue.indexOf(q),1); return renderQueue(); }
  if(ds.retry&&q){ queue.splice(queue.indexOf(q),1); return dateienVerarbeiten([q.file]); }
  if(ds.hand&&q){ q.daten=normalisieren({typ:"ladung",rechnungsdatum:heute()}); q.status=""; return renderQueue(); }
  if(ds.rm&&q){ const [k,i]=ds.rmp.split("."); q.daten[k].splice(+i,1); return renderQueue(); }
  if(ds.add&&q){ q.daten[ds.addp].push(ds.addp==="lv"?{datum:"",uhrzeit:"",ort:"",art:"DC",kwh:null,kosten:null}:{monat:"",art:"Grundgebühr",betrag:null}); return renderQueue(); }
  const bestaet=async(fn)=>{ if(b.dataset.sure){ b.disabled=true; try{await fn(); toast("Gelöscht.");}catch(x){toast("Löschen fehlgeschlagen ("+(x.code||"Fehler")+")");} } else { b.dataset.sure="1"; b.textContent="Wirklich löschen?"; setTimeout(()=>{ if(b.isConnected){delete b.dataset.sure;b.textContent="Löschen";} },4000);} };
  if(ds.delR) return bestaet(async()=>{ const id=ds.delR, r=S.r.get(id);
    await D.loeschen(COL.lv,[...S.lv.values()].filter(v=>v.rechnung===id).map(v=>v._id));
    await D.loeschen(COL.zk,[...S.zk.values()].filter(z=>z.rechnung===id).map(z=>z._id));
    await loeschen(COL.r,id); if(r) belege.loeschen(r.asset).catch(()=>{}); });
  if(ds.delFk) return bestaet(async()=>{ const a=S.fk.get(ds.delFk)?.asset; await loeschen(COL.fk,ds.delFk); belege.loeschen(a).catch(()=>{}); });
  if(ds.delKm) return bestaet(async()=>{ const a=S.km.get(ds.delKm)?.asset; await loeschen(COL.km,ds.delKm); belege.loeschen(a).catch(()=>{}); });
  if(ds.editFk){ const k=S.fk.get(ds.editFk), f=$("#f-fk"); for(const [n,v] of Object.entries({id:k._id,kategorie:k.kategorie,bezeichnung:k.bezeichnung,betrag:num(k.betrag,2),intervall:k.intervall,von:k.von,bis:k.bis||"",verteilen:k.verteilen||1,ust:String(k.ust??19),notiz:k.notiz||""})) f.elements[n].value=v; f.scrollIntoView({behavior:"smooth",block:"center"}); return; }
  if(ds.editKm){ const k=S.km.get(ds.editKm), f=$("#f-km"); f.elements.monat.value=k.monat; f.elements.stand.value=k.stand??""; f.elements.km.value=k.km??""; f.elements.notiz.value=k.notiz||""; f.scrollIntoView({behavior:"smooth",block:"center"}); return; }
  if(ds.editLv){ location.hash="#kosten"; setTimeout(()=>{ const v=S.lv.get(ds.editLv), f=$("#f-lv");
    for(const [n,w] of Object.entries({id:v._id,datum:v.datum,uhrzeit:v.uhrzeit||"",anbieter:v.anbieter,art:v.art||"DC",kwh:num(v.kwh,3),kosten:num(v.kosten,2),preis:"",ort:v.ort||""})) f.elements[n].value=w;
    $("#lv-del").hidden=false; $("#lv-del").dataset.id=v._id; f.scrollIntoView({behavior:"smooth",block:"center"}); },50); return; }
  if(b.id==="lv-del") return bestaet(async()=>{ await loeschen(COL.lv,b.dataset.id); $("#f-lv").reset(); b.hidden=true; });
  if(ds.x) return exportieren(ds.x,b);
});
document.addEventListener("reset",e=>{ if(!e.target.closest("#app")) return; if(e.target.getAttribute("id")==="f-lv") $("#lv-del").hidden=true; if(e.target.elements.id) e.target.elements.id.value=""; });
document.addEventListener("submit",async e=>{
  if(!e.target.closest("#app")) return;
  e.preventDefault(); const f=e.target, v=Object.fromEntries(new FormData(f)); const btn=f.querySelector("button[type=submit]"), fid=f.getAttribute("id");
  try{ btn.disabled=true;
    const zweimal=(sig,text)=>{ if(f.dataset.dupOk===sig){ delete f.dataset.dupOk; return false; } f.dataset.dupOk=sig; toast(text+" – zum Speichern erneut tippen."); return true; };
    if(fid==="f-fk"){ const betrag=zahl(v.betrag); if(betrag==null) throw new Error("Betrag angeben");
      const alt=v.id?S.fk.get(v.id):null;
      const dup=fkDuplikat({kategorie:v.kategorie.trim(),betrag,von:v.von,belegnr:alt?.belegnr,belegdatum:alt?.belegdatum},v.id||null);
      if(dup&&zweimal("fk"+dup._id+betrag,"Gleiche Kostenposition existiert bereits: "+fkText(dup))) return;
      await schreiben(COL.fk,v.id||neueId("fk"),{kategorie:v.kategorie.trim(),bezeichnung:v.bezeichnung.trim(),betrag,intervall:v.intervall,von:v.von,bis:v.bis||null,verteilen:Math.max(1,parseInt(v.verteilen)||1),ust:+v.ust,notiz:v.notiz,belegnr:alt?.belegnr??"",belegdatum:alt?.belegdatum??"",asset:alt?.asset??null,sha256:alt?.sha256??null});
      f.reset(); toast("Kostenposition gespeichert."); }
    if(fid==="f-km"||fid==="f-km2"){ const stand=zahl(v.stand), km=zahl(v.km); if(stand==null&&km==null) throw new Error("Kilometerstand oder km angeben");
      if(!/^\d{4}-\d{2}$/.test(v.monat)) throw new Error("Monat angeben");
      if(stand!=null){ const andere=[...S.km.values()].filter(k=>k.stand!=null&&k.monat!==v.monat).sort((a,b)=>a.monat<b.monat?-1:1);
        const vor=andere.filter(k=>k.monat<v.monat).at(-1), nach=andere.find(k=>k.monat>v.monat);
        if(vor&&stand<vor.stand) throw new Error(`Kilometerstand ${num(stand,0)} ist kleiner als Ende ${mName(vor.monat)} (${num(vor.stand,0)}).`);
        if(nach&&stand>nach.stand) throw new Error(`Kilometerstand ${num(stand,0)} ist größer als Ende ${mName(nach.monat)} (${num(nach.stand,0)}).`); }
      const alt=S.km.get(v.monat)||{};
      if(alt.stand!=null&&stand!=null&&alt.stand!==stand&&zweimal("km"+v.monat+stand,`Für ${mName(v.monat)} ist schon ${num(alt.stand,0)} km erfasst – wird ersetzt`)) return;
      await schreiben(COL.km,v.monat,{...Object.fromEntries(Object.entries(alt).filter(([k])=>k!=="_id")),monat:v.monat,stand,km,notiz:v.notiz??alt.notiz??""}); f.reset(); toast(`Kilometer ${mName(v.monat)} gespeichert.`); }
    if(fid==="f-lv"){ const kwh=zahl(v.kwh); let kosten=zahl(v.kosten); if(kosten==null&&zahl(v.preis)!=null) kosten=r2(kwh*zahl(v.preis)); if(!(kwh>0)||kosten==null) throw new Error("kWh und Kosten oder Preis angeben");
      const alt=v.id?S.lv.get(v.id):null;
      const dup=lvDuplikat({datum:v.datum,uhrzeit:v.uhrzeit,kwh},null,v.id||null);
      if(dup&&zweimal("lv"+dup._id+kwh,`Ladevorgang ${dDe(dup.datum)} mit ${num(dup.kwh,2)} kWh ist bereits erfasst (${dup.anbieter})`)) return;
      await schreiben(COL.lv,v.id||neueId("lv"),{rechnung:alt?.rechnung??null,anbieter:v.anbieter.trim(),datum:v.datum,uhrzeit:v.uhrzeit,ort:v.ort,art:v.art,kwh,kosten,notiz:alt?.notiz??""}); f.reset(); toast("Ladevorgang gespeichert."); }
  }catch(x){ toast(x.message||("Speichern fehlgeschlagen ("+x.code+")")); } finally{ btn.disabled=false; render(); }
});
const inp=$("#datei"), drop=$("#drop");
inp.addEventListener("change",()=>{ const f=[...inp.files]; inp.value=""; if(f.length) dateienVerarbeiten(f); });
drop.addEventListener("dragover",e=>{e.preventDefault();drop.classList.add("on");});
drop.addEventListener("dragleave",()=>drop.classList.remove("on"));
drop.addEventListener("drop",e=>{e.preventDefault();drop.classList.remove("on"); const f=[...e.dataTransfer.files]; if(f.length) dateienVerarbeiten(f);});
document.addEventListener("change",async e=>{ if(e.target.id!=="restore") return; const f=e.target.files[0]; e.target.value=""; if(f) wiederherstellen(f); });

/* ---------- Export ---------- */
const sichern = (name,data) => D.sichern(CFG.titel.replace(/\s+/g,"_")+"_"+name,data);
const csv = rows => "\ufeff"+rows.map(r=>r.map(c=>{ const s=String(c??""); return /[;"\n]/.test(s)?`"${s.replace(/"/g,'""')}"`:s; }).join(";")).join("\r\n");
const zeitraumTxt = A => A.monate.length?`${mName(A.monate[0])} – ${mName(A.monate.at(-1))}`:"";
const dateiZeit = A => A.monate.length?($("#jahr").value!=="alle"?$("#jahr").value:`${A.monate[0]}_bis_${A.monate.at(-1)}`):"leer";

function pdfNeu(titel,A){
  const {jsPDF}=window.jspdf; const d=new jsPDF({orientation:"landscape",unit:"mm",format:"a4"});
  d.setFont("helvetica","bold"); d.setFontSize(18); d.text(titel,14,16);
  d.setFont("helvetica","normal"); d.setFontSize(10); d.setTextColor(110); d.text(`Zeitraum ${zeitraumTxt(A)} · erstellt am ${dDe(heute())}`,14,22); d.setTextColor(20);
  return d;
}
function pdfKacheln(d,items,y){
  const w=(297-28-(items.length-1)*4)/items.length;
  items.forEach(([l,v,hl],i)=>{ const x=14+i*(w+4); d.setDrawColor(hl?13:200,hl?118:200,hl?128:200); d.setLineWidth(hl?0.6:0.2); d.roundedRect(x,y,w,17,1.5,1.5);
    d.setFontSize(8); d.setTextColor(110); d.text(l,x+3,y+5.5); d.setFontSize(13); d.setTextColor(20); d.setFont("helvetica","bold"); d.text(v,x+3,y+13); d.setFont("helvetica","normal"); });
  return y+23;
}
function pdfTab(d,titel,head,body,y,foot){
  if(y>170){ d.addPage(); y=16; }
  d.setFont("helvetica","bold"); d.setFontSize(12); d.text(titel,14,y); d.setFont("helvetica","normal");
  d.autoTable({startY:y+3,head:[head],body,foot:foot?[foot]:undefined,theme:"plain",margin:{left:14,right:14},
    styles:{fontSize:8.5,cellPadding:1.6,halign:"right"},columnStyles:{0:{halign:"left"}},
    headStyles:{textColor:110,fontStyle:"bold",lineWidth:{bottom:0.2},lineColor:180},footStyles:{fontStyle:"bold",lineWidth:{top:0.4},lineColor:20},
    didParseCell:c=>{ if(c.section==="body") {c.cell.styles.lineWidth={bottom:0.1}; c.cell.styles.lineColor=225;} }});
  return d.lastAutoTable.finalY+8;
}
function gkPdfRows(g){
  return {head:["Monat","km","Laden",...g.kat,"Gesamt","€/km","€/100 km"],
    body:g.zeilen.map(r=>[mName(r.monat),num(r.km,0),eur(r.laden),...g.kat.map(c=>eur(r.fix[c])),eur(r.gesamt),eur(r.ekm,3),eur(r.ekm?r.ekm*100:null)]),
    foot:["Gesamt",num(g.su.km,0),eur(g.su.laden),...g.kat.map(c=>eur(g.su.fix[c])),eur(g.su.gesamt),eur(g.su.ekm,3),eur(g.su.ekm?g.su.ekm*100:null)]};
}
function pdfKm(A){
  const d=pdfNeu("Kosten je Kilometer – "+CFG.modell,A), g=kz(A.ges,A.kmSum), b=A.brutto.su, n=A.netto.su;
  let y=pdfKacheln(d,[["Kosten je km netto",eur(n.ekm,3),1],["Kosten je km brutto",eur(b.ekm,3),1],["Gefahren",num(A.kmSum,0)+" km"],["Gesamtkosten netto",eur(n.gesamt)],["Gesamtkosten brutto",eur(b.gesamt)],["Verbrauch",num(g.kwh100,1)+" kWh/100 km"]],28);
  let t=gkPdfRows(A.netto); y=pdfTab(d,"Kosten je Kilometer netto (ohne Vorsteuer)",t.head,t.body,y,t.foot);
  t=gkPdfRows(A.brutto); y=pdfTab(d,"Kosten je Kilometer brutto",t.head,t.body,y,t.foot);
  const fk=[...S.fk.values()].sort((a,c)=>a.kategorie<c.kategorie?-1:1), ans=k=>k.intervall==="einmalig"?k.betrag/Math.max(1,k.verteilen||1):k.intervall==="jaehrlich"?k.betrag/12:k.betrag;
  const iv={monatlich:"monatlich",jaehrlich:"jährlich, 1/12 je Monat",einmalig:"einmalig"};
  y=pdfTab(d,"Erfasste Kostenpositionen",["Kostenart","Bezeichnung","Betrag brutto","Ansatz","USt","je Monat brutto","je Monat netto"],
    [["Laden",`${g.n} Ladevorgänge, ${num(g.kwh,1)} kWh, Ø ${eur(g.eff,3)}/kWh`,eur(g.summe),"laut Rechnungen","19 %","–","–"],
     ...fk.map(k=>[k.kategorie,k.bezeichnung,eur(k.betrag),iv[k.intervall]+(k.intervall==="einmalig"&&k.verteilen>1?`, auf ${k.verteilen} Monate verteilt`:""),num(k.ust??19,0)+" %",eur(ans(k)),eur(netto(ans(k),k.ust??19))])],y);
  d.setFontSize(8); d.setTextColor(110); d.text(d.splitTextToSize("Netto = brutto abzüglich der enthaltenen, als Vorsteuer abziehbaren Umsatzsteuer. Kilometer aus dem Fahrtenbuch (Kilometerstand am Monatsende). Ladekosten aus den Einzelrechnungen inkl. Grundgebühren.",269),14,Math.min(y,200));
  return d;
}
function pdfLaden(A){
  const d=pdfNeu("Ladekostenbericht – "+CFG.modell,A), g=kz(A.ges,A.kmSum);
  let y=pdfKacheln(d,[["Ladevorgänge",String(g.n)],["Geladen",num(g.kwh,1)+" kWh"],["Ladekosten",eur(g.summe)],["Ø je kWh",eur(g.eff,3),1],["Gefahren",num(A.kmSum,0)+" km"],["Ladekosten je 100 km",eur(g.eur100)]],28);
  y=pdfTab(d,"Monatsübersicht",["Monat","km","Vorgänge","kWh","Kosten","Ø €/kWh","inkl. Gebühren","kWh/100 km","€/100 km"],
    A.monate.map(m=>{const k=kz(A.mon[m],A.km[m]);return [mName(m),num(k.km,0),k.n,num(k.kwh,1),eur(k.summe),eur(k.preis,3),eur(k.eff,3),num(k.kwh100,1),eur(k.eur100)];}),y,
    ["Gesamt",num(A.kmSum,0),g.n,num(g.kwh,1),eur(g.summe),eur(g.preis,3),eur(g.eff,3),num(g.kwh100,1),eur(g.eur100)]);
  y=pdfTab(d,"Je Ladeanbieter",["Anbieter","Vorgänge","kWh","Ladekosten","Gebühren","Ø €/kWh","Ø je Vorgang","günstigster","teuerster"],
    Object.entries(A.an).map(([n,a])=>[n,kz(a)]).sort((x,c)=>x[1].eff-c[1].eff).map(([n,k])=>[n,k.n,num(k.kwh,1),eur(k.kosten),eur(k.zusatz),eur(k.eff,3),eur(k.mittel,3),eur(k.min,3),eur(k.max,3)]),y);
  y=pdfTab(d,"Je Säulenbetreiber",["Betreiber","Vorgänge","kWh","Kosten","Ø €/kWh"],
    Object.entries(A.cpo).map(([n,a])=>[n,kz(a)]).sort((x,c)=>x[1].preis-c[1].preis).map(([n,k])=>[n,k.n,num(k.kwh,1),eur(k.kosten),eur(k.preis,3)]),y);
  y=pdfTab(d,"Alle Ladevorgänge",["Datum","Anbieter","Ort / Betreiber","Art","kWh","Kosten","€/kWh"],
    A.lv.map(v=>[`${dDe(v.datum)} ${v.uhrzeit||""}`,v.anbieter,v.ort,v.art,num(v.kwh,2),eur(v.kosten),eur(v.kosten/v.kwh,3)]),y);
  return d;
}
function htmlBericht(A){
  const css=[...document.querySelectorAll("style")].map(s=>s.textContent).join("\n");
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Fahrzeugkostenbericht ${esc(CFG.modell)}</title><style>${css}
  body{background:var(--bg)}</style></head><body><div class="band"><p class="sub">${esc(CFG.modell)}</p>${$("#v-uebersicht").innerHTML}${$("#v-laden").innerHTML.replace(/<button[^>]*>.*?<\/button>/g,"")}
  <p class="note">Erstellt am ${dDe(heute())}.</p></div></body></html>`;
}
async function exportieren(art,btn){
  const A=auswerten(), st=$("#x-status"), dz=dateiZeit(A);
  if(!A.monate.length&&!art.startsWith("json")) return toast("Noch keine Daten zum Exportieren.");
  try{
    if(art.startsWith("pdf")){
      if(!window.jspdf||!window.jspdf.jsPDF) return toast("PDF-Bibliothek nicht geladen – bitte Seite neu öffnen.");
      const d=art==="pdf-km"?pdfKm(A):pdfLaden(A);
      return sichern(`${art==="pdf-km"?"Kosten_je_km":"Ladekostenbericht"}_${dz}.pdf`,d.output("blob"));
    }
    if(art==="html") return sichern(`Fahrzeugkostenbericht_${dz}.html`,htmlBericht(A));
    if(art==="csv-lv") return sichern(`Ladevorgaenge_${dz}.csv`,csv([["Datum","Uhrzeit","Anbieter","Ort / Betreiber","Art","kWh","Kosten brutto €","€/kWh","Rechnung"],
      ...A.lv.map(v=>[dDe(v.datum),v.uhrzeit,v.anbieter,v.ort,v.art,num(v.kwh,3),num(v.kosten,2),num(v.kosten/v.kwh,4),S.r.get(v.rechnung)?.nummer||""])]));
    if(art==="csv-monat"){ const m=$("#x-monat").value, lv=A.lv.filter(v=>v.datum.startsWith(m)), zk=A.zk.filter(z=>z.monat===m), rows=[[`Ladekosten ${mName(m)}`],[],["Datum","Uhrzeit","Anbieter","Ort / Säulenbetreiber","Art","kWh","Kosten brutto €","€/kWh"],
        ...lv.map(v=>[dDe(v.datum),v.uhrzeit,v.anbieter,v.ort,v.art,num(v.kwh,3),num(v.kosten,2),num(v.kosten/v.kwh,3)])];
      if(zk.length) rows.push([],["Gebühren","","Anbieter","Art","","","Betrag brutto €"],...zk.map(z=>["","",z.anbieter,z.art,"","",num(z.betrag,2)]));
      rows.push([],["Zusammenfassung","","Anbieter","Ladevorgänge","kWh","Ladekosten €","Gebühren €","Gesamt €","Ø €/kWh inkl. Gebühren"]);
      for(const [n,a] of Object.entries(A.ma[m]||{})){ const k=kz(a); rows.push(["","",n,k.n,num(k.kwh,3),num(k.kosten,2),num(k.zusatz,2),num(k.summe,2),num(k.eff,3)]); }
      const g=kz(A.mon[m]||agg(),A.km[m]); rows.push(["","","GESAMT",g.n,num(g.kwh,3),num(g.kosten,2),num(g.zusatz,2),num(g.summe,2),num(g.eff,3)]);
      if(g.km) rows.push(["","","Gefahrene km",num(g.km,0),"kWh/100 km",num(g.kwh100,1),"€/100 km",num(g.eur100,2)]);
      const zb=A.brutto.zeilen.find(z=>z.monat===m), zn=A.netto.zeilen.find(z=>z.monat===m);
      if(A.hatFk&&zb){ rows.push([],["Tatsächliche Fahrzeugkosten","","Kostenart","Brutto €","Netto €"],["","","Laden (inkl. Gebühren)",num(zb.laden,2),num(zn.laden,2)],
        ...A.brutto.kat.map(c=>["","",c,num(zb.fix[c],2),num(zn.fix[c],2)]),["","","GESAMT",num(zb.gesamt,2),num(zn.gesamt,2)]);
        if(zb.km) rows.push(["","","Kosten je km",num(zb.ekm,3),num(zn.ekm,3)],["","","Kosten je 100 km",num(zb.ekm*100,2),num(zn.ekm*100,2)]); }
      return sichern(`Ladekosten_${m}.csv`,csv(rows)); }
    if(art.startsWith("json")){ const o={version:2,fahrzeug:FZG,exportiert:heute()}; for(const k of Object.keys(COL)) o[COL[k]]=Object.fromEntries([...S[k].entries()].map(([id,v])=>{const {_id,...r}=v;return [id,r];}));
      if(art==="json-voll"){ o.belege={}; const pf=[...new Set(Object.keys(COL).flatMap(k=>[...S[k].values()]).map(v=>v.asset).filter(Boolean))]; let n=0; btn.disabled=true;
        try{ for(const p of pf){ st.textContent=`Beleg ${++n} von ${pf.length} wird geladen …`; const b=await belege.holen(p); o.belege[p]={typ:b.type,daten:await alsBase64(b)}; } } finally{ btn.disabled=false; st.textContent=""; } }
      return await sichern(`${art==="json-voll"?"Vollsicherung":"Sicherung"}_${heute()}.json`,JSON.stringify(o)); }
  }catch(e){ toast("Export fehlgeschlagen: "+(e.message||e.code||e)); }
}
const alsBase64 = b => new Promise((ok,nein)=>{ const l=new FileReader(); l.onload=()=>ok(l.result.split(",")[1]); l.onerror=()=>nein(l.error); l.readAsDataURL(b); });
async function wiederherstellen(file){
  const st=$("#x-status");
  try{ const o=JSON.parse(await file.text());
    if(o.fahrzeug&&o.fahrzeug!==FZG) throw new Error("Diese Sicherung gehört zu einem anderen Fahrzeug.");
    const pfad=p=>p?FZG+"/"+String(p).split("/").pop():null, liste=[];
    for(const c of Object.values(COL)) for(const [id,v] of Object.entries(o[c]||{})) if(v&&typeof v==="object") liste.push([c,id,"asset" in v?{...v,asset:pfad(v.asset)}:v]);
    if(!liste.length) throw new Error("Die Datei enthält keine Einträge.");
    const bl=Object.entries(o.belege||{}); let n=0;
    for(const [p,b] of bl){ st.textContent=`Beleg ${++n} von ${bl.length} wird gespeichert …`;
      const bytes=Uint8Array.from(atob(b.daten),c=>c.charCodeAt(0)); await belege.hochladen(bytes,b.typ,pfad(p).split("/")[1].replace(/\.[^.]+$/,"")); }
    await D.schreibenAlle(liste);
    toast(`${liste.length} Einträge${bl.length?` und ${bl.length} Belege`:""} eingespielt.`);
  }catch(e){ toast("Sicherung konnte nicht eingespielt werden: "+(e.message||e.code)); }
  finally{ if($("#x-status")) $("#x-status").textContent=""; }
}

/* ---------- Vollbild ---------- */
{ const vb=$("#vollbild"), de=document.documentElement;
  const an=()=>document.fullscreenElement||document.webkitFullscreenElement;
  if(document.fullscreenEnabled||document.webkitFullscreenEnabled) vb.hidden=false;
  const label=()=>{ vb.textContent=an()?"⤡ Vollbild beenden":"⤢ Vollbild"; };
  vb.addEventListener("click",async()=>{ try{
      if(an()) await (document.exitFullscreen||document.webkitExitFullscreen).call(document);
      else await (de.requestFullscreen||de.webkitRequestFullscreen).call(de);
    }catch(e){ toast("Vollbild ist in dieser Ansicht nicht möglich."); } });
  document.addEventListener("fullscreenchange",label); document.addEventListener("webkitfullscreenchange",label); }

/* ---------- Start ---------- */
pdfjsLib.GlobalWorkerOptions.workerSrc="vendor/pdf.worker.min.js";
$("#ki-hinweis").textContent="PDFs, Scans und Fotos werden von Claude gelesen. Dazu geht der Inhalt des Belegs an Anthropic.";
await abonnieren();
};
