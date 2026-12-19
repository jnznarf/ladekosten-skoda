# Ladekosten Skoda

Eigenständige Web-App: Ladevorgänge, Belege, Kilometer und Kosten je Kilometer.

- Oberfläche: statische Dateien über GitHub Pages
- Daten und Belege: Supabase, getrennt nach Fahrzeug, Zugriff erst nach zweitem Faktor (`aal2`)
- Auslesen von Belegen: Supabase Edge Function `beleg-lesen`; der API-Schlüssel liegt nur dort
- Mercedes und Skoda nutzen denselben Programmcode. Unterschiede: `config.js`, `manifest.webmanifest`, `index.html` (Name) und `icons/`
- Keine Rechnungen, Sicherungen oder geheimen Schlüssel in dieses Repository laden.
