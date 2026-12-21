"use strict";
// Anmeldung: Passwort → Code aus der Code-App → App. Danach startet app.js über window.starteApp(sb).
(() => {
const $ = s => document.querySelector(s);
const C = window.APP_CONFIG || {}, SITZUNG = C.fahrzeug + "-sitzung", AKTIV = C.fahrzeug + "-aktiv", WARTEN = 30 * 60_000;
let sb, faktorId = null, laeuft = false;
let neuesPasswort = /[#&]type=recovery(&|$)/.test(location.hash);
const linkFehler = /[#&]error(_code)?=/.test(location.hash);

function zeige(name){
  for (const v of document.querySelectorAll("[id^=tor-]")) v.hidden = v.id !== "tor-" + name;
  $("#app").hidden = name !== "app";
}
function hinweis(titel, text, knopf, aktion){
  $("#hinweisTitel").textContent = titel; $("#hinweisText").textContent = text;
  const k = $("#hinweisKnopf"); k.hidden = !knopf; k.textContent = knopf || ""; k.onclick = aktion || null; zeige("hinweis");
}
function melde(wo, text, gut){ const m = $(wo + " .meldung"); m.textContent = text || ""; m.classList.toggle("gut", !!gut); }
function deutsch(e){
  const t = String(e?.message || e), c = e?.code || "";
  if (c === "invalid_credentials" || /invalid login/i.test(t)) return "E-Mail oder Passwort ist falsch.";
  if (c === "mfa_verification_failed" || /invalid totp/i.test(t)) return "Der Code stimmt nicht. Bitte den aktuellen Code eingeben.";
  if (e?.status === 429 || /rate limit/i.test(t)) return "Zu viele Versuche. Bitte einige Minuten warten.";
  if (c === "weak_password") return "Das Passwort ist zu schwach. Bitte ein längeres wählen.";
  if (c === "same_password") return "Das neue Passwort muss sich vom bisherigen unterscheiden.";
  if (e?.name === "AuthRetryableFetchError" || /fetch|network|load failed/i.test(t)) return "Keine Verbindung zum Server. Bitte Internet prüfen.";
  return "Das hat nicht geklappt: " + t;
}
function formular(id, aktion){
  $(id).addEventListener("submit", async ev => {
    ev.preventDefault();
    const k = $(id + " .pri"); if (k.disabled) return;
    k.disabled = true; melde(id, "");
    try { await aktion(); } catch (e) { melde(id, deutsch(e)); } finally { k.disabled = false; }
  });
}
const pruefe = ({data, error}) => { if (error) throw error; return data; };

async function abmelden(){
  zeige("laden");
  try { await Promise.race([sb.auth.signOut({scope: "local"}), new Promise(r => setTimeout(r, 3000))]); } catch {}
  sessionStorage.removeItem(SITZUNG); sessionStorage.removeItem(AKTIV);
  // Nach dem Abmelden zurück zur Portalansicht
  location.replace(C.portal || location.pathname);
}
const abgelaufen = () => { const t = +sessionStorage.getItem(AKTIV); return t > 0 && Date.now() - t > WARTEN; };
function ablaufPruefen(){ if (sessionStorage.getItem(SITZUNG) && abgelaufen()) { abmelden(); return true; } return false; }
function aktiv(){ if (sessionStorage.getItem(SITZUNG) && !ablaufPruefen()) sessionStorage.setItem(AKTIV, Date.now()); }

async function weiter(){
  const {session} = pruefe(await sb.auth.getSession());
  if (!session) {
    zeige("login");
    if (linkFehler) melde("#loginForm", "Der Link ist ungültig oder abgelaufen. Bitte einen neuen anfordern.");
    return;
  }
  if (!sessionStorage.getItem(AKTIV)) sessionStorage.setItem(AKTIV, Date.now());
  const stufe = pruefe(await sb.auth.mfa.getAuthenticatorAssuranceLevel());
  if (stufe.currentLevel !== "aal2") return codeSchritt();
  if (neuesPasswort) return zeige("neupw");
  return app();
}
async function app(){
  if (pruefe(await sb.rpc("ladekosten_erlaubt", {fzg: C.fahrzeug})) !== true)
    return hinweis("Kein Zugriff", "Ihr Zugang ist für dieses Fahrzeug noch nicht freigeschaltet.", "Abmelden", abmelden);
  zeige("app");
  if (!laeuft) { laeuft = true; await window.starteApp(sb); }
}
async function codeSchritt(){
  const f = pruefe(await sb.auth.mfa.listFactors()), fertig = f.totp.find(x => x.status === "verified");
  $("#code").value = ""; melde("#codeForm", ""); $("#einrichten").hidden = !!fertig;
  if (fertig) {
    faktorId = fertig.id; $("#codeTitel").textContent = "Bestätigungscode";
    $("#codeText").textContent = "Bitte den aktuellen Code aus Ihrer Code-App eingeben (Eintrag „GCF“).";
  } else {
    for (const x of f.all.filter(x => x.status !== "verified")) pruefe(await sb.auth.mfa.unenroll({factorId: x.id}));
    const neu = pruefe(await sb.auth.mfa.enroll({factorType: "totp", issuer: "GCF", friendlyName: "GCF " + new Date().toISOString()}));
    faktorId = neu.id; $("#codeTitel").textContent = "Zweiten Faktor einrichten";
    $("#codeText").textContent = "Scannen Sie den QR-Code, zum Beispiel mit der iPhone-Kamera für die App „Passwörter“. Geben Sie danach den angezeigten Code ein.";
    $("#qr").src = neu.totp.qr_code; $("#geheim").textContent = neu.totp.secret;
    const uri = neu.totp.uri || ""; $("#otpLink").hidden = !uri.startsWith("otpauth://"); if (!$("#otpLink").hidden) $("#otpLink").href = uri;
  }
  zeige("code"); $("#code").focus();
}
const versuche = f => f().catch(e => hinweis("Verbindung fehlgeschlagen", deutsch(e), "Erneut versuchen", () => location.reload()));

function start(){
  if (window.top !== window.self) return hinweis("Nicht verfügbar", "Die App kann nicht innerhalb einer anderen Seite angezeigt werden.");
  if (!C.supabaseUrl || !C.supabaseKey) return hinweis("App noch nicht eingerichtet", "Bitte die beiden Supabase-Werte in der Datei config.js eintragen.");
  if (/^sb_secret_/.test(C.supabaseKey)) return hinweis("Falscher Schlüssel", "In config.js steht ein geheimer Schlüssel. Bitte sofort in Supabase ersetzen und den „Publishable key“ eintragen.");
  sb = supabase.createClient(C.supabaseUrl, C.supabaseKey, {auth: {storage: window.sessionStorage, storageKey: SITZUNG, flowType: "implicit"}});
  if (ablaufPruefen()) return;

  formular("#loginForm", async () => {
    pruefe(await sb.auth.signInWithPassword({email: $("#email").value.trim(), password: $("#passwort").value}));
    $("#passwort").value = ""; sessionStorage.setItem(AKTIV, Date.now()); await weiter();
  });
  formular("#codeForm", async () => {
    const code = $("#code").value.replace(/\D/g, "");
    if (code.length !== 6) return melde("#codeForm", "Der Code hat 6 Ziffern.");
    try { pruefe(await sb.auth.mfa.challengeAndVerify({factorId: faktorId, code})); }
    catch (e) { $("#code").value = ""; $("#code").focus(); throw e; }
    $("#qr").removeAttribute("src"); $("#otpLink").removeAttribute("href"); $("#geheim").textContent = "";
    await weiter();
  });
  $("#code").addEventListener("input", () => { if (/^\d{3}\s?\d{3}$/.test($("#code").value)) $("#codeForm").requestSubmit(); });
  formular("#pwForm", async () => {
    if ($("#pw1").value !== $("#pw2").value) return melde("#pwForm", "Die beiden Passwörter stimmen nicht überein.");
    pruefe(await sb.auth.updateUser({password: $("#pw1").value}));
    neuesPasswort = false; $("#pwForm").reset(); await app();
  });
  $("#vergessen").onclick = async () => {
    const email = $("#email"); if (!email.reportValidity()) return;
    const {error} = await sb.auth.resetPasswordForEmail(email.value.trim(), {redirectTo: location.origin + location.pathname});
    melde("#loginForm", error ? deutsch(error) : "Falls ein Zugang besteht, ist eine E-Mail mit einem Link unterwegs.", !error);
  };
  for (const b of document.querySelectorAll(".abmelden")) b.onclick = abmelden;
  for (const ev of ["pointerdown", "keydown"]) addEventListener(ev, aktiv, {passive: true});
  document.addEventListener("visibilitychange", () => { if (!document.hidden) ablaufPruefen(); });
  setInterval(ablaufPruefen, 20_000);
  sb.auth.onAuthStateChange(ev => { if (ev === "SIGNED_OUT" && laeuft) setTimeout(() => location.replace(location.pathname)); });
  versuche(weiter);
}
document.addEventListener("DOMContentLoaded", start);
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
})();
