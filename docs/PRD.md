# Crossword-assistant — Produktni dokument zahtev (PRD)

> **Status:** Usklajen PRD (pripravljeno za podroben načrt izdelave)  
> **Vizualna referenca:** [docs/images/](file:///d:/Programming/crossword-assistant/docs/images) (modernizirana in prečiščena izvedba na osnovi predlog)  
> **Izhodiščni dokumenti:** [crossword_assistant_prd.md](file:///d:/Programming/crossword-assistant/docs/crossword_assistant_prd.md), [forum-feature-prd.md](file:///d:/Programming/crossword-assistant/docs/forum-feature-prd.md), [improvement.md](file:///d:/Programming/crossword-assistant/docs/improvement.md), [QWEN.md](file:///d:/Programming/crossword-assistant/docs/QWEN.md)

---

## 1. Pregled izdelka

**Crossword-assistant** je spletna aplikacija za hitro reševanje križank in raziskovanje besed ter njihovih pomenov v več jezikih (začetno **slovenščina** in **angleščina**). Združuje:
- hiter iskalnik besed po vzorcih (`?`, `*`) in pomenih,
- uporabniško skupnost (forum in prispevanje besed/pomenov v slovar),
- osebno nadzorno ploščo (*Dashboard*) za upravljanje slovarja, osebne statistike, nastavitev in uporabnikov,
- pripravljeno osnovo (*hooke*) za prihodnjo monetizacijo (paketi *Free* / *Paid* in prostor za oglase).

---

## 2. Cilji in obseg (Scope)

### 2.1 Cilji
1. Zagotoviti hitro (<500 ms) in natančno iskanje po besedah in pomenih v **SL** in **EN** (vključno z nadomestnimi znaki `?`/`*` in dopolnilnimi *fuzzy* zadetki na koncu seznama z jasno oznako razloga ujemanja), z arhitekturo, ki omogoča dodajanje novih jezikov prek tabele `languages`.
2. Ponuditi čist, moderen in odziven uporabniški vmesnik v svetlem in temnem načinu (*Light / Dark mode*), ki ohranja barvno identiteto in razporeditev iz [docs/images/](file:///d:/Programming/crossword-assistant/docs/images) v bolj sodobni in prečiščeni izvedbi, s preklopom jezika spletne strani (**EN / SL**).
3. Uvesti granularni sistem pravic s tremi neodvisnimi vlogami na uporabnika (paket, forum, slovar) ter zastavico `is_superadmin`.
4. Vključiti pregledno upravljanje predlogov za slovar s potekom odobritve (`pending`, `approved`, `declined`) in zaznavo podvojenih vnosov.
5. Vključiti preprost, uporaben forum (teme, kategorije, priljubljene, komentarji, všečki, odgovori).
6. Pripraviti arhitekturne in UI nastavke (*hooke*) za kasnejšo uvedbo plačljivih naročnin in oglasov.
7. Izgradnjo izvesti **najprej na testnih (mock) podatkih** od začetne (landing) strani naprej, nato pa v kasnejši fazi povezati s Supabase podatkovno bazo.

### 2.2 Izven trenutnega obsega (Non-Goals za prvo izdajo)
- Integracija plačilnega sistema (Stripe / računi / dejansko zaračunavanje) — pripravijo se le polja v bazi, konfiguracija limitov in UI prikazi paketov.
- Povezava z dejansko oglasno mrežo (AdSense ipd.) — prikaže se le rezerviran prostor (*Ad Placeholder*) za uporabnike paketa `free`.
- Napredne funkcije foruma (zasebna vabila, značke/gamifikacija, potisna/e-poštna obvestila, poročanje objav) — predvideno za kasnejšo nadgradnjo foruma.

---

## 3. Uporabniške vloge, paketi in pravice (RBAC)

Vsak registriran uporabnik ima v profilu **tri ločene kategorije vlog**:

1. **Naročniški paket (`plan_tier`):**
   - `free` (privzeto ob registraciji)
   - `paid` (priprava za plačljiv Pro paket)
2. **Vloga v slovarju (`dictionary_role`):**
   - `user` (privzeto) — lahko oddaja nove predloge besed/pomenov, ureja/briše svoje `pending` predloge.
   - `editor` — vse pravice `user` + lahko pregleduje, ureja, potrjuje (`approved`) in zavrača (`declined`) predloge drugih uporabnikov.
   - `admin` — vse pravice `editor` + lahko trajno briše vnose, upravlja jezike slovarja ter dodeljuje vloge.
3. **Vloga na forumu (`forum_role`):**
   - `user` (privzeto) — lahko ustvarja teme, komentira, všečka, odgovarja in označuje priljubljene teme; ureja/briše svoje objave.
   - `editor` — vse pravice `user` + moderiranje foruma (urejanje/skrivanje/brisanje neprimernih objav, zaklepanje/pripenjanje tem).
   - `admin` — vse pravice `editor` + upravljanje kategorij foruma in dodeljevanje forumskih vlog.

> **Opomba za upravljanje uporabnikov (`Dashboard → Users`):**  
> Samo uporabnik z ločeno sistemsko zastavico **`is_superadmin = true`** ima dostop do zavihka `Users`, kjer lahko drugim uporabnikom spreminja `plan_tier`, `dictionary_role`, `forum_role` ter upravlja račune. Uporabnik ne more izbrisati samega sebe.

### 3.1 Kvote in monetizacijski "hooki" (začetne nastavitve)

| Zmožnost | Gost (neprijavljen) | Prijavljen (`free`) | Prijavljen (`paid`) *(hook)* |
| :--- | :---: | :---: | :---: |
| Demo iskanje na Landing strani | **2 demo iskanji / dan** (po IP) | Da | Da |
| Dnevna omejitev iskanj | 2 / dan (demo na Landing strani) | **10 iskanj / dan** | Neomejeno (ali višja meja) |
| Napredni filtri (*Advanced Filters*) | Ne (samo po prijavi) | **Da (odklenjeno za `free`)** | Da |
| Oddaja novih besed/pomenov | Ne | **5 predlogov / mesec** | Neomejeno |
| Prikaz oglasov (*Ad Placeholder*) | Da | Da | Skrito (brez oglasov) |

---

## 4. Podprti jeziki (Slovar + UI i18n)

### 4.1 Dinamični jeziki slovarja (`languages` tabela)
- Seznam jezikov slovarja ni trdo kodiran v kodi aplikacije, temveč živi v tabeli `languages` v bazi (začetna zapisa: `sl` — Slovenščina, `en` — English).
- Glavna tabela `words` se preko tujega ključa povezuje na `languages`.
- Vsak nov jezik, dodan v tabelo `languages` (npr. `de`, `hr`, `it`), se samodejno prikaže v izbirnikih za iskanje, oddajo besed in uporabniških nastavitvah.
- V tabeli `languages` se hranijo tudi metapodatki jezika (koda, ime, aktivnost `is_active`, opcijsko PostgreSQL FTS/kolacijska konfiguracija).

### 4.2 Jezik uporabniškega vmesnika (UI i18n)
- Gumb v glavi aplikacije (`EN` / `SL`) preklaplja **jezik celotne spletne strani** (meniji, gumbi, opisi, obrazci, obvestila o napakah).
- Začetno podprta jezika vmesnika: **EN** in **SL** (arhitekturno pripravljeno za dodatne prevode).
- Izbira jezika vmesnika in izbira jezika slovarja za iskanje sta ločeni (uporabnik ima lahko vmesnik v SL in išče angleške besede ali obratno). Privzeti jezik slovarja si lahko uporabnik nastavi v `Dashboard → Settings`.

---

## 5. Funkcionalne zahteve po modulih

### 5.1 Landing stran (`/`)
Referenca: [landing_page](file:///d:/Programming/crossword-assistant/docs/images/landing_page/screen.png)
- **Glava (Header):** Logo `Crossword-assistant`, navigacija (`Home`, `Start Solving`, `Forum`, `Pricing`), preklop jezika strani (`EN`/`SL`), preklop teme (`Light`/`Dark`), `Login` / `Sign up` (oz. za prijavljenega uporabnika `Home`, `Dashboard`, `Forum`, uporabniško ime in `Logout`).
- **3-stolpčna postavitev (na večjih zaslonih):**
  - **Levi stolpec:** *Recent Forum Posts* (zadnjih ~5 javnih objav na forumu z avatarjem, imenom, časom in predogledom).
  - **Sredina (Hero + Demo):** Naslov, hiter demo iskalnik (števec preostalih iskanj) in kartica **Word of the Day** (naključna ali dnevno izbrana beseda + pomen za izbrani jezik).
  - **Desni stolpec:** Statistika v realnem času (*Words in dictionary*, *Words added by users (last 30 days)*, *Number of searches (last 30 days)*) + *Ad Placeholder*.
- **Spodnje sekcije:** *App Features* (4 ključne prednosti), primerjalna tabela *Free Tier vs. Pro Tier*, *Testimonials*, *Choose Your Plan* (CTA gumbi kot nastavki za kasnejšo monetizacijo), *Footer* (Privacy Policy, Terms of Service, kontakt).

### 5.2 Glavno iskanje (`/search` oz. domači pogled prijavljenega uporabnika)
Referenca: [main_app](file:///d:/Programming/crossword-assistant/docs/images/main_app/screen.png)
- **Iskalna vrstica:**
  - Izbirnik jezika slovarja (polnjen iz tabele `languages`, npr. `Slovenian`, `English`).
  - Vnosno polje za besedo, vzorec ali ključno besedo pomena.
  - Gumb `Search`.
- **Logika iskanja:**
  - **Primarni zadetki (vrstni red najprej):**
    - **Z wildcard znaki (`?` ali `*`):** Iskanje poteka **izključno v stolpcu `word`** (npr. `w?rd` → `word`, `ward`; `p*t` → `pot`, `planet`).
    - **Brez wildcard znakov:** Iskanje poteka **v obeh poljih — `word` in `meaning`** (case-insensitive ujemanje znotraj niza, npr. `ILIKE '%iskalni_niz%'`).
  - **Sekundarni zadetki — Fuzzy iskanje (prikazani za primarnimi zadetki):**
    - Dodatno se poiščejo podobne besede (`pg_trgm` / podobnost niza, v mock fazi algoritem podobnosti npr. trigrami / Levenshtein) ter se prikažejo **pod** primarnimi zadetki, brez podvajanja že najdenih besed.
  - **Oznaka razloga ujemanja (Match Badge):**
    - Vsak zadetek v rezultatih jasno prikaže oznako, na podlagi česa je bil izbran (npr. `Pattern`, `Word`, `Meaning`, `Word + Meaning` ali `Fuzzy`), da uporabnik takoj loči natančne/vzorčne zadetke od podobnih (*fuzzy*) predlogov.
  - Upoštevajo se samo zapisi s statusom `approved`.
- **Napredni filtri (*Advanced Filters* — odklenjeni tudi za `free`):**
  - `Word Length`: natančna dolžina besede (0 ali prazno = poljubna dolžina). Če uporabnik vnese vzorec samo z `?` (brez `*`), se dolžina lahko samodejno upošteva iz dolžine vzorca.
  - `Frequency Range`: `Min` in `Max` številčna vrednost frekvence.
  - `Excluded words or patterns`: seznam izrazov/črk, ločenih z vejico, ki jih izključimo iz rezultatov.
- **Prikaz rezultatov:**
  - Tabela s stolpci: `WORD` (+ značka ujemanja), `FREQ` (dinamična oznaka `High`, `Med`, `Low` po 30-dnevnem drsečem oknu — glej razdelek 6.2 in 9.1), `MEANING` (vsi potrjeni pomeni posamezne besede, ločeni z ločilno črto).
  - Paginacija (izbira št. zadetkov na stran, npr. 10 / 20 / 50, gumbi Prejšnja/Naslednja/Številke strani).
  - Jasna stanja: *Skeleton* nalaganje med poizvedbo, prijazno sporočilo ob 0 zadetkih, sporočilo ob doseženi dnevni kvoti iskanj, validacija praznega/neveljavnega vnosa.

### 5.3 Avtentikacija (`/login`, `/signup`, `/forgot-password`)
Referenci: [sign_up_log_in_screen_1](file:///d:/Programming/crossword-assistant/docs/images/sign_up_log_in_screen_1/screen.png), [sign_up_log_in_screen_2](file:///d:/Programming/crossword-assistant/docs/images/sign_up_log_in_screen_2/screen.png)
- Split-screen postavitev (levo temna predstavitvena plošča z mrežo črk, desno obrazec z zavihkoma `Sign Up` / `Log In`).
- **Prijava (`Log In`):**
  - `Continue with Google` (Supabase Google OAuth).
  - Prijava z **Nickname ali Email** + **Password** + povezava `Forgot Password?`.
- **Registracija (`Sign Up`):**
  - `Continue with Google` (ob prvi Google prijavi uporabnik po potrebi izbere unikaten `Nickname` ali se generira in ga lahko nastavi).
  - Ročna registracija: `Nickname` (min. 3 znaki, unikaten), `Email Address`, `Password` (min. 8 znakov, vsaj ena mala črka, ena velika črka ter ena številka ali simbol), potrditev `Terms of Service` in `Privacy Policy`.

### 5.4 Dashboard (`/dashboard/...`)
Zaščiteno območje za prijavljene uporabnike z levim stranskim menijem (avatar, vzdevek, oznaka paketa npr. `FREE MEMBER` / `PRO MEMBER`, navigacija: `Manage dictionary`, `Users`, `Stats`, `Settings`).

1. **Manage dictionary (`/dashboard/manage-dictionary`)**
   Referenca: [manage_dictionary](file:///d:/Programming/crossword-assistant/docs/images/manage_dictionary/screen.png), [add_submission](file:///d:/Programming/crossword-assistant/docs/images/manage_dictionary_add_submission/screen.png), [duplicate_entry](file:///d:/Programming/crossword-assistant/docs/images/manage_dictionary_add_submission_duplicate_entry/screen.png)
   - Tabela vnosov s stolpci: `TYPE` (`WORD` / `MEANING`), `CONTENT` (beseda), `LANG` (`sl`, `en`, ...), `MEANING`, **`STATUS`** (`pending`, `approved`, `declined`), `SUBMITTED` (vzdevek avtorja), `ACTIONS` (uredi, izbriši, ter za `editor`/`admin` tudi potrdi/zavrni).
   - Filtri po statusu (`pending` / `approved` / `declined`) in jeziku + paginacija.
   - Gumb `+ Add Submission` odpre obrazec (`Dictionary Language`, `Word`, `Meaning`).
   - **Zaznava podvojitev:** Pred/med oddajo sistem preveri, ali beseda v izbranem jeziku že obstaja. Če obstaja, prikaže opozorilo *Duplicate Entry Found* in izpiše obstoječo besedo z njenimi pomeni. Uporabnik lahko v tem primeru odda nov pomen kot predlog tipa `MEANING` (`pending`), povezan na obstoječo besedo (ali prekliče).
   - **Omejitev oddaj:** Uporabniki paketa `free` lahko oddajo največ **5 predlogov na mesec** (prikaz preostale mesečne kvote).
   - Navaden `user` vidi svoje predloge; `editor` in `admin` vidita vse čakajoče (`pending`) in obstoječe vnose za pregled in moderiranje.

2. **Users (`/dashboard/users`)** — samo za **`is_superadmin = true`**
   Referenca: [manage_users](file:///d:/Programming/crossword-assistant/docs/images/manage_users/screen.png)
   - Tabela uporabnikov s stolpci: `NICKNAME`, `EMAIL`, `PLAN` (`free` / `paid`), `FORUM ROLE` (`admin` / `editor` / `user`), `DICT ROLE` (`admin` / `editor` / `user`), `SUPERADMIN`, `ACTION` (uredi, izbriši).
   - Iskanje/filtriranje uporabnikov in paginacija.

3. **Stats (`/dashboard/stats`)**
   - Zavihek prikazuje **osebno statistiko prijavljenega uporabnika**:
     - skupno število oddanih predlogov v slovar,
     - število sprejetih (`approved`) predlogov,
     - število zavrnjenih (`declined`) predlogov (in čakajočih `pending`),
     - število opravljenih iskanj (danes, ta mesec / skupaj, ter preostanek do dnevne omejitve).
     - Preostala mesečna kvota oddaj predlogov (npr. `3 / 5` za paket `free`).

4. **Settings (`/dashboard/settings`)**
   Referenca: [settings](file:///d:/Programming/crossword-assistant/docs/images/settings/screen.png)
   - **Personal Profile:** prikaz zaklenjenih polj `Nickname` in `Email Address`, nalaganje/odstranitev profilne slike (`Upload photo` → Supabase Storage, validacija tipa slike in velikosti do 5 MB).
   - **App Preferences:** izbira `Default Dictionary Language` (iz tabele `languages`).
   - **Security:** sprememba gesla (`Current Password`, `New Password`, `Confirm New Password`) z validacijo pravil kompleksnosti.

### 5.5 Forum (`/forum`, `/forum/[id]`)
Referenci: [forum_page_1](file:///d:/Programming/crossword-assistant/docs/images/forum_page_1/screen.png), [forum_page_2](file:///d:/Programming/crossword-assistant/docs/images/forum_page_2/screen.png)
Začetna, poenostavljena in stabilna različica foruma:
- **Seznam tem (`/forum`):**
  - Filter po kategoriji (*Any Categories*, npr. *Crossword*, *Puzzles Help*, *Feedback*, *Lounge*, *General Discussion*), iskalnik po naslovih in vsebini objav, sortiranje (`Newest post`, `Most active`, `Most popular`).
  - Gumb `+ New Topic` (za prijavljene uporabnike) za ustvarjanje teme (naslov, opis, kategorija).
  - Vsaka tema prikazuje naslov, kratek opis, oznako kategorije, zvezdico za dodajanje med priljubljene, število komentarjev in čas zadnje objave.
  - Desni stolpec: **My Favorites** (hiter dostop do priljubljenih tem uporabnika) + *Ad Placeholder* (za `free`).
- **Podrobnost teme (`/forum/[id]`):**
  - Povezava `Back to Forum`, naslov teme, avtor, datum, število odgovorov, zvezdica za priljubljene.
  - Urejevalnik komentarja (`Add a Comment`) z osnovnim oblikovanjem (krepko, ležeče, povezava, slika — varno sanitizirano) in gumbom `Submit Comment`.
  - Seznam komentarjev s sortiranjem (`Newest` / `Oldest` / `Most liked`), gumbom za všeček (števec) in gumbom `Reply` (odgovor na komentar), ter paginacijo.
  - Osnovno moderiranje za `forum_role` `editor`/`admin` (zaklepanje teme, brisanje/skrivanje objave).
- **Integracija v stranski vrstici:** Levi stolpec *Recent Forum Posts* na Landing strani, glavnem iskalniku in forumu prikazuje zadnjih 5 objav z neposredno povezavo do teme.

---

## 6. Visokonivojska podatkovna shema (Supabase PostgreSQL)

### 6.1 Slovar in jeziki
- **`languages`**
  - `id` (`serial` PK), `code` (`text` unique, npr. `'sl'`, `'en'`), `name` (`text`, npr. `'Slovenian'`, `'English'`), `native_name` (`text`), `fts_config` (`text`, npr. `'english'`, `'simple'`), `is_active` (`boolean` default `true`), `created_at` (`timestamptz`)
- **`words`**
  - `id` (`bigserial` PK), `word` (`text` not null), `length` (`int` generated always as `char_length(word)` stored), `frequency` (`int` default `0`), `language_id` (`int` FK → `languages.id`), `status` (`submission_status`: `'pending' | 'approved' | 'declined'`), `user_add` (`uuid` FK → `auth.users`), `time_add` (`timestamptz`), `user_mod` (`uuid` FK → `auth.users`), `time_mod` (`timestamptz`)
  - Edinstvenost: `unique (language_id, lower(word))` (preprečevanje podvojitev znotraj jezika)
  - Indeksi: `GIN (word gin_trgm_ops)` za hitre vzorce `*`/`?` in `ILIKE`, B-tree indeks na `(language_id, status, length, frequency DESC)`.
- **`meanings`**
  - `id` (`bigserial` PK), `word_id` (`bigint` FK → `words.id` on delete cascade), `meaning` (`text` not null), `status` (`submission_status`), `user_add` (`uuid`), `time_add` (`timestamptz`), `user_mod` (`uuid`), `time_mod` (`timestamptz`)
  - Indeksi: `GIN (meaning gin_trgm_ops)` za hitro podnizno iskanje (`ILIKE '%...%'` brez fuzzy).

### 6.2 Uporabniki, vloge in kvote
- **`profiles`**
  - `id` (`uuid` PK, FK → `auth.users.id` on delete cascade)
  - `nickname` (`text` unique, min 3 znaki)
  - `avatar_url` (`text` nullable)
  - `default_language_id` (`int` FK → `languages.id`)
  - `plan_tier` (`enum`: `'free' | 'paid'`, default `'free'`)
  - `dictionary_role` (`enum`: `'user' | 'editor' | 'admin'`, default `'user'`)
  - `forum_role` (`enum`: `'user' | 'editor' | 'admin'`, default `'user'`)
  - `is_superadmin` (`boolean`, default `false`)
  - `created_at`, `updated_at` (`timestamptz`)
- **`user_search_limits`** / **`search_logs`** / **`word_search_hits`**
  - Sledenje dnevnim iskanjem (po `user_id` ali `ip_address` za goste) z atomarnimi PostgreSQL funkcijami (`INSERT ... ON CONFLICT`).
  - Beleženje skupnega števila iskanj na uporabnika (za `Dashboard → Stats`) in števila iskanj v zadnjih 30 dneh (za desni panel s statistiko).
  - **Dinamična frekvenca (30-dnevno drseče okno — nastavljivo obdobje):** beleženje zadetkov/iskanj besed z datumom (`word_search_hits`) za preračun frekvence v zadnjih *N* dneh (privzeto `30 dni`, konfigurabilno v nastavitvah sistema) ter posodabljanje dinamičnih pragov (`High` / `Med` / `Low`) na ravni jezika.

### 6.3 Forum in skupine uporabnikov
- **`forum_categories`**: `id`, `slug`, `name`, `description`
- **`forum_topics`**: `id`, `category_id`, `title`, `description`, `visibility` (`'public' | 'private'`), `created_by`, `is_locked`, `is_pinned`, `post_count`, `last_post_at`, `created_at`, `updated_at`, `deleted_at`
- **`forum_posts`**: `id`, `topic_id`, `created_by`, `content`, `reply_to_post_id` (nullable FK), `like_count`, `is_edited`, `created_at`, `updated_at`, `deleted_at`
- **`forum_topic_favorites`**: `(topic_id, user_id)` unique
- **`forum_post_likes`**: `(post_id, user_id)` unique
- **`user_groups`**: `id` (`uuid` PK), `owner_id` (`uuid` FK → `profiles.id`), `name`, `description`, `created_at`, `updated_at` (`unique (owner_id, lower(name))`)
- **`user_group_members`**: `id`, `group_id` (`uuid` FK → `user_groups.id` on delete cascade), `user_id` (`uuid` FK → `profiles.id` on delete cascade), `added_at` (`unique (group_id, user_id)`)
- **`forum_topic_allowed_groups`**: `id`, `topic_id` (`bigint` FK → `forum_topics.id` on delete cascade), `group_id` (`uuid` FK → `user_groups.id` on delete cascade), `added_at` (`unique (topic_id, group_id)`)

### 6.4 Varnost (RLS)
- Row-Level Security (RLS) vključen na vseh tabelah.
- Javno branje samo za `approved` besede/pomene in ne-izbrisane javne teme/objave foruma.
- Urejanje, potrjevanje in brisanje strogo omejeno na lastnika (`pending` vnosi / lastne objave) ali ustrezno vlogo (`dictionary_role` / `forum_role`), upravljanje uporabnikov pa izključno na `is_superadmin = true`.
- Nikakor ne zaupamo vlogam iz odjemalca — preverjanje poteka prek RLS in varnih Server Actions.

---

## 7. Tehnični sklad, dizajn in nefunkcionalne zahteve

- **Frontend:** Next.js 15+ (App Router), React 19, TypeScript, Tailwind CSS (barvna paleta `#f7d155`, `#f8f8f5`, `#221e10` in pisava `Space Grotesk` iz `docs/images`, nadgrajena z bolj modernim, čistim in zračnim videzom kartic, robov ter tipografije).
- **Podatkovni sloj (postopni prehod):** Čist repozitorijski/servisni vmesnik (`lib/repositories/*`), ki v prvih fazah uporablja **testne (mock) podatke**, v fazi integracije baze pa se brez sprememb UI-ja preklopi na Supabase.
- **Backend & Baza (kasnejša faza):** Supabase (PostgreSQL z `pg_trgm` in `unaccent`, Supabase Auth z Email + Google OAuth, Supabase Storage za avatarje, Supabase CLI migracije brez lokalnega Dockerja).
- **Testiranje:** Vitest za unit teste (prevajanje vzorcev `?`/`*`, fuzzy algoritem, validacija vhodov, 30-dnevni izračun frekvenc) + **notranji brskalnik** za vizualno in interaktivno E2E testiranje vseh zaslonov in tokov (brez Playwrighta).
- **Gostovanje:** Vercel + Supabase Cloud.
- **Zmogljivost:** Iskalne poizvedbe <500 ms (podprto z GIN trigram indeksi in paginacijo na strežniku).
- **Dostopnost in odzivnost:** Mobilna prilagoditev (zložljivi stranski paneli, vsaj 48px cilji za dotik, fokus stanja za tipkovnico).

---

## 8. Faziranje izdelave (Mock-First, UI-First)

Razvoj poteka postopno: najprej celoten uporabniški vmesnik in logika na testnih (mock) podatkih od začetne strani naprej, nato pa povezava s Supabase bazo in uvoz slovarja:

1. **Faza 1 — Ogrodje, moderniziran Design System, i18n & Landing stran (`/`):**
   - Inicializacija Next.js + Tailwind CSS projekta, svetla/temna tema, i18n (`EN`/`SL`), skupni layout (Header, Footer, stranska panela), sloj za mock podatke ter celotna **Landing stran** (hero z demo iskalnikom `2/2`, Word of the Day, statistika zadnjih 30 dni, Recent Forum Posts, App Features, Free vs. Pro primerjava, Testimonials, Ad Placeholder).
   - Vizualno in interaktivno preverjanje v notranjem brskalniku (desktop + mobile, light + dark, EN + SL).
2. **Faza 2 — Glavni iskalnik & Avtentikacija (Mock):**
   - Glavni iskalnik (`/search`): iskanje po besedi + pomenu (`?`, `*` samo po besedi; brez wildcardov po obeh), dopolnilni **fuzzy** zadetki na dnu seznama, **oznake razloga ujemanja** (`Pattern`, `Word`, `Meaning`, `Fuzzy`), Advanced Filters, paginacija, dinamični izračun `FREQ` (`High`/`Med`/`Low` nad 30-dnevnim oknom na mock podatkih), omejitev 10 iskanj/dan.
   - Zasloni za prijavo/registracijo (`/login`, `/signup`, `/forgot-password`) z mock sejo in hitrim preklopom testnih vlog/paketov za razvoj.
3. **Faza 3 — Dashboard (Mock):**
   - `Manage dictionary`: tabela vnosov (`pending`/`approved`/`declined`), `+ Add Submission` z zaznavo podvojitev (*Duplicate Entry Found*), mesečna omejitev 5 predlogov, odobritev/zavrnitev za `dictionary_role` `editor`/`admin`.
   - `Stats`: osebna statistika (oddani, sprejeti, zavrnjeni predlogi, število iskanj in preostale kvote).
   - `Settings`: profil, avatar, privzeti jezik slovarja, sprememba gesla.
   - `Users` (samo `is_superadmin`): pregled in urejanje `plan_tier`, `dictionary_role`, `forum_role`, `is_superadmin`.
4. **Faza 4 — Forum (Mock):**
   - Seznam tem (`/forum`), kategorije, iskanje, sortiranje, `+ New Topic`, *My Favorites*, podrobnost teme (`/forum/[id]`) s komentarji, odgovori, všečki, moderiranjem ter sinhronizacijo *Recent Forum Posts* v stranskem stolpcu.
5. **Faza 5 — Integracija Supabase baze & Uvoz slovarja:**
   - Migracije (`languages`, `words`, `meanings`, `profiles`, `word_search_hits`, `user_search_limits`, `forum_*`, RLS politike, `pg_trgm` indeksi).
   - Zamenjava mock repozitorijev s Supabase Auth, Storage in Server Actions ter uvedba 30-dnevne funkcije za dinamične `FREQ` pragove.
   - Priprava uvoznih skript ter dekodiranje/migracija in uvoz uporabnikovega obstoječega slovarja.
6. **Faza 6 — Končno testiranje, optimizacija & Objava:**
   - Celovit pregled vseh tokov v notranjem brskalniku, merjenje hitrosti poizvedb (<500 ms), preverjanje RLS in varnosti, objava na Vercel.

---

## 9. Sprejete tehnične odločitve za dinamiko in uvoz

### 9.1 Dinamični `FREQ` (`High` / `Med` / `Low`) — 30-dnevno drseče okno (Varianta C)
- Izbran je pristop **drsečega okna** s privzetim obdobjem **30 dni** (vrednost okna naj bo shranjena kot konfiguracijski parameter, da jo lahko kadarkoli spremenimo brez sprememb kode).
- Frekvenca posamezne besede temelji na zadetkih/iskanjih v zadnjih *N* dneh (`rolling_hits_Nd`, opcijsko v kombinaciji z začetno bazično frekvenco slovarja).
- Pragova za oznaki `Med` in `High` se periodično preračunata na ravni posameznega jezika (npr. na osnovi percentilov aktivnih zadetkov v zadnjih 30 dneh) in shranita v tabelo `languages` (`freq_med_threshold`, `freq_high_threshold`), tako da je branje med iskanjem `O(1)` in ne vpliva na <500 ms odzivnost.

### 9.2 Uvoz obstoječega slovarja
- Pripravile se bodo standardizirane uvozne skripte (batch import v `words` + `meanings` z `on conflict`).
- V Fazi 5 bova skupaj pregledala obstoječo zaklenjeno bazo slovarja, izvozila/pretvorila podatke in jih uvozila v Supabase shemo.
