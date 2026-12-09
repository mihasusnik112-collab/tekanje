# Tekalna Steza Pro

PWA spletna aplikacija (`index.html`) za nadzor tekalne steze prek **Web Bluetooth (FTMS / FitShow)**, merilnika srčnega utripa, sinhronizacijo s **Supabase** in osebnega **Gemini AI** trenerja.

## Glavne funkcionalnosti
- **Supabase Auth & RLS**: prijava z e-pošto in geslom ali Magic Linkom; vsak uporabnik vidi in ureja samo svoje podatke (`auth.uid() = user_id` v [supabase/rls.sql](supabase/rls.sql)).
- **Cona 2 Avto-HR**: samodejno, nežno prilagajanje hitrosti glede na srčni utrip (cilj 60–70 % Max HR), z nastavljivimi omejitvami min/max hitrosti in varnim obnašanjem ob izgubi signala.
- **5-sekundni vzorci vadbe in izvoz**: shranjevanje časovnih vzorcev v `workout_samples` za grafe poteka vadbe v zgodovini ter izvoz za notranji tek v **FIT**, **TCX** in **GPX**.
- **Načrt za hujšanje & tedenski koledar**: kalkulator (7700 kcal/kg), protokoli *12-3-30*, *Cona 2*, *HIIT* ter tedenski koledar s samodejnim označevanjem opravljenih vadb iz zgodovine.
- **Gemini AI z nadzorom zasebnosti**: pred prvim pošiljanjem zdravstvenih podatkov (bolezni, zdravila, spanje) prikaže pogovorno okno s predogledom in možnostjo izklopa v profilu.

## Zagon in nastavitev Supabase
1. Odpri `index.html` prek lokalnega strežnika (npr. `npx serve .` ali GitHub Pages — Web Bluetooth in PWA zahtevata `https://` ali `http://localhost`).
2. V **Supabase Dashboard -> SQL Editor** zaženi [supabase/rls.sql](supabase/rls.sql), da ustvariš stolpce `user_id`, tabelo `workout_samples`, RLS politike in migriraš obstoječe zapise.

## Avtomatski testi
Testi uporabljajo vgrajeni Node.js test runner (`node:test`, brez zunanjih knjižnic) in preverjajo dejanske funkcije neposredno iz `index.html`:
- izračun kalorij (`calculateTreadmillKcal` — ACSM hoja in tek),
- branje GPX datotek, izračun razdalje (`haversineDistance`, `parseGpxXml`) in naklonov,
- prehode intervalov (`executeStep`), omejitev naklona in zaznavo fizične ustavitve steze.

Zagon z enim ukazom (zahteva Node.js 18+):

```bash
npm test
```

ali neposredno brez `npm`:

```bash
node --test tests/app.test.mjs
```
