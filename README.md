# Tekalna Steza Pro

PWA (`index.html`) za tekalno stezo: Web Bluetooth (FTMS / FitShow), utrip, Supabase Auth in Gemini. Objavljeno je na GitHub Pages iz veje `main` (koren repozitorija):

https://mihasusnik112-collab.github.io/tekanje/

## Lokalni zagon

Web Bluetooth in service worker potrebujeta `https://` ali `http://localhost`. Datoteke ne odpiraj prek `file://`.

```bash
python3 -m http.server 8765
```

Odpri `http://127.0.0.1:8765/index.html`. `treadmill.html` preusmeri na `index.html`.

Na iPhonu in iPadu Web Bluetooth ni na voljo. Stezo poveži v Chromu na Androidu.

## Prijava in baza

Aplikacija uporablja Supabase Auth (e-pošta/geslo ali Magic Link). Politike so v [`supabase/rls.sql`](supabase/rls.sql): `auth.uid() = user_id`. Skript zaženi ročno v Supabase SQL Editorju, šele ko je račun ustvarjen in so obstoječi zapisi pripisani temu računu. Vrstni red (varnostna kopija, migracija, šele nato RLS, nato rotacija ključev) je v opisu pull requesta.

Gemini ključa v kodi ni. Po prijavi ga vnesi v zavihku Profili. Pred pošiljanjem zdravstvenih podatkov aplikacija pokaže soglasje.

## Testi

```bash
npm test
```

`tests/app.test.mjs` preverja kalorije, GPX in intervale. `tests/ble.test.mjs` preverja FTMS, FitShow in RSC na lažni Bluetooth napravi. `tests/statsyear.test.mjs` preverja letni filter skupne statistike.
