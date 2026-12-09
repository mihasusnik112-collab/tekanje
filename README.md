# Tekalna Steza Pro

Spletna aplikacija (PWA) za tekalno stezo: Bluetooth (FTMS / FitShow), intervali, GPX, zgodovina in izbirni Gemini trener. Vse teče v brskalniku; strežniškega dela v tem repozitoriju ni.

## Lokalni zagon

Potreben je Chrom (Web Bluetooth) in statični strežnik. Odpiranje `index.html` neposredno z diska (`file://`) za service worker in Bluetooth ni primerno.

```bash
python3 -m http.server 8765
```

Odpri `http://127.0.0.1:8765/index.html`. `treadmill.html` samo preusmeri na `index.html`.

Gemini ključa v kodi ni. V zavihku **Profili** ga vnesi sam (Google AI Studio) in klikni **Shrani ključ**. Ključ ostane v `localStorage` tega brskalnika.

Profili, ki so že shranjeni v brskalniku ali v Supabase, se ob zagonu naložijo. Prazen brskalnik dobi generičen profil »Uporabnik« (70 kg), brez vnaprej vpisanih osebnih podatkov.

## Objava

Naloži vsebino repozitorija na statični gostitelj (na primer GitHub Pages ali poljuben HTTP strežnik) tako, da je koren mape z `index.html`, `sw.js`, `manifest.json` in `icon.svg`. HTTPS je potreben za service worker in Web Bluetooth.

Po objavi nove verzije aplikacija ob naslednjem zagonu sama odjavi stari service worker, ko se spremeni `APP_BUILD` v `index.html`.

## Baza (Supabase)

Naslov projekta in publishable ključ sta v `index.html` (`initSupabase`). To je javni ključ za brskalnik. Varnost podatkov drži **Row Level Security**, ne skrivnost ključa.

Datoteka [`supabase/rls.sql`](supabase/rls.sql) vklopi RLS na tabelah `profiles`, `workouts`, `routes` in `interval_programs` ter dovoli dostop samo vlogi `authenticated`. Zaženi jo ročno v Supabase SQL Editorju. Repozitorij je ne pošlje v bazo sam.

Kompromis: aplikacija nima prijave. Dokler skripta ni pognana, anonimni ključ bere in piše vse vrstice. Ko skripto poženeš, današnji ključ neha delovati, dokler odjemalec ne uporablja Supabase Auth. Politike v datoteki so vmesne (vsak prijavljeni uporabnik vidi vse vrstice). Naslednji korak je stolpec `user_id` in pogoj `auth.uid() = user_id`.

Ista datoteka naredi `gravity_pct` in `impact_saved_kg` opcijska, če obstajata. Aplikacija teh dveh polj ne pošilja več.
