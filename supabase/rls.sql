-- ============================================================================
-- TEKALNA STEZA PRO — Supabase Auth, user_id migracija in RLS (Row Level Security)
-- ============================================================================
-- Navodila za zagon v Supabase Dashboard -> SQL Editor:
--   1. Če še nimaš ustvarjenega računa v Supabase Auth, najprej zaženi ta skript
--      (ali se najprej registriraj v aplikaciji in nato zaženi skript).
--   2. Če želiš obstoječe zapise (kjer je user_id IS NULL) pripisati točno
--      določenemu uporabniku, spodaj v razdelku "5. MIGRACIJA OBSTOJEČIH PODATKOV"
--      vpiši svoj e-poštni naslov v spremenljivko v_owner_email in zaženi skript
--      (skript je 100 % idempotenten — varno ga lahko poženeš večkrat).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. DODAJANJE STOLPCA user_id V VSE TABELE
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid();

ALTER TABLE public.workouts
    ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid();

ALTER TABLE public.routes
    ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid();

ALTER TABLE public.interval_programs
    ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid();

-- Zagotovi privzeto vrednost auth.uid() pri novih vnosih (tudi če stolpec že obstaja)
ALTER TABLE public.profiles          ALTER COLUMN user_id SET DEFAULT auth.uid();
ALTER TABLE public.workouts          ALTER COLUMN user_id SET DEFAULT auth.uid();
ALTER TABLE public.routes            ALTER COLUMN user_id SET DEFAULT auth.uid();
ALTER TABLE public.interval_programs ALTER COLUMN user_id SET DEFAULT auth.uid();

-- ----------------------------------------------------------------------------
-- 2. INDEKSI ZA HITRO FILTRIRANJE PO user_id
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_profiles_user_id          ON public.profiles (user_id);
CREATE INDEX IF NOT EXISTS idx_workouts_user_id          ON public.workouts (user_id);
CREATE INDEX IF NOT EXISTS idx_routes_user_id            ON public.routes (user_id);
CREATE INDEX IF NOT EXISTS idx_interval_programs_user_id ON public.interval_programs (user_id);

-- ----------------------------------------------------------------------------
-- 3. POSODOBITEV UNIKATNOSTI NA TABELI profiles: (name) -> (user_id, name)
--    Omogoči, da imata dva različna Auth uporabnika profil z istim imenom.
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    con_name text;
BEGIN
    -- Odstrani morebitno staro UNIQUE omejitev samo na stolpcu (name)
    FOR con_name IN
        SELECT c.conname
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = 'public'
          AND t.relname = 'profiles'
          AND c.contype = 'u'
          AND array_length(c.conkey, 1) = 1
          AND (
              SELECT a.attname
              FROM pg_attribute a
              WHERE a.attrelid = t.oid AND a.attnum = c.conkey[1]
          ) = 'name'
    LOOP
        EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT %I', con_name);
    END LOOP;

    -- Dodaj kompozitno UNIQUE omejitev (user_id, name), če še ne obstaja
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = 'public'
          AND t.relname = 'profiles'
          AND c.conname = 'profiles_user_id_name_key'
    ) THEN
        ALTER TABLE public.profiles
            ADD CONSTRAINT profiles_user_id_name_key UNIQUE (user_id, name);
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 4. PRAVICE (REVOKE anon, GRANT authenticated) IN STROGI RLS PRAVILNIKI
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE
    public.profiles,
    public.workouts,
    public.routes,
    public.interval_programs
FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
    public.profiles,
    public.workouts,
    public.routes,
    public.interval_programs
TO authenticated;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

-- Omogoči RLS na vseh 4 tabelah
ALTER TABLE public.profiles          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workouts          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.routes            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.interval_programs ENABLE ROW LEVEL SECURITY;

-- Odstrani VSE stare politike na teh 4 tabelah (npr. stare odprte "anon" politike),
-- da ne ostane nobena permisivna politika, ki bi zaobšla auth.uid() = user_id.
DO $$
DECLARE
    pol record;
BEGIN
    FOR pol IN
        SELECT schemaname, tablename, policyname
        FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename IN ('profiles', 'workouts', 'routes', 'interval_programs')
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', pol.policyname, pol.schemaname, pol.tablename);
    END LOOP;
END $$;

-- PROFILES: uporabnik vidi in ureja samo svoje profile
CREATE POLICY "profiles_select_own"
    ON public.profiles FOR SELECT TO authenticated
    USING (auth.uid() = user_id);

CREATE POLICY "profiles_insert_own"
    ON public.profiles FOR INSERT TO authenticated
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "profiles_update_own"
    ON public.profiles FOR UPDATE TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "profiles_delete_own"
    ON public.profiles FOR DELETE TO authenticated
    USING (auth.uid() = user_id);

-- WORKOUTS: uporabnik vidi in ureja samo svoje vadbe
CREATE POLICY "workouts_select_own"
    ON public.workouts FOR SELECT TO authenticated
    USING (auth.uid() = user_id);

CREATE POLICY "workouts_insert_own"
    ON public.workouts FOR INSERT TO authenticated
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "workouts_update_own"
    ON public.workouts FOR UPDATE TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "workouts_delete_own"
    ON public.workouts FOR DELETE TO authenticated
    USING (auth.uid() = user_id);

-- ROUTES: uporabnik vidi in ureja samo svoje proge, avdio, slike in metapodatke
CREATE POLICY "routes_select_own"
    ON public.routes FOR SELECT TO authenticated
    USING (auth.uid() = user_id);

CREATE POLICY "routes_insert_own"
    ON public.routes FOR INSERT TO authenticated
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "routes_update_own"
    ON public.routes FOR UPDATE TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "routes_delete_own"
    ON public.routes FOR DELETE TO authenticated
    USING (auth.uid() = user_id);

-- INTERVAL_PROGRAMS: uporabnik vidi in ureja samo svoje intervalne programe
CREATE POLICY "interval_programs_select_own"
    ON public.interval_programs FOR SELECT TO authenticated
    USING (auth.uid() = user_id);

CREATE POLICY "interval_programs_insert_own"
    ON public.interval_programs FOR INSERT TO authenticated
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "interval_programs_update_own"
    ON public.interval_programs FOR UPDATE TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "interval_programs_delete_own"
    ON public.interval_programs FOR DELETE TO authenticated
    USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 5. MIGRACIJA OBSTOJEČIH PODATKOV (user_id IS NULL -> obstoječi lastnik)
-- ----------------------------------------------------------------------------
-- Kako deluje:
--   - Če vpišeš svoj e-poštni naslov v v_owner_email (npr. 'miha@primer.si'),
--     se vsi obstoječi zapisi brez user_id pripišejo temu računu.
--   - Če pustiš v_owner_email prazen ('') in je v auth.users točno 1 uporabnik,
--     se zapisi samodejno pripišejo temu edinemu uporabniku.
--   - Če v auth.users še ni uporabnika, se ta blok varno preskoči; po prvi
--     registraciji v aplikaciji preprosto ponovno zaženi ta skript.
DO $$
DECLARE
    v_owner_email text := ''; -- <-- Opcijsko vpiši svoj e-poštni naslov, npr. 'tvoj@email.si'
    v_owner_id    uuid;
    v_user_count  int;
    v_cnt_prof    int := 0;
    v_cnt_work    int := 0;
    v_cnt_rout    int := 0;
    v_cnt_prog    int := 0;
BEGIN
    IF length(trim(v_owner_email)) > 0 THEN
        SELECT id INTO v_owner_id
        FROM auth.users
        WHERE lower(email) = lower(trim(v_owner_email))
        LIMIT 1;

        IF v_owner_id IS NULL THEN
            RAISE NOTICE 'Uporabnik z e-pošto "%" še ne obstaja v auth.users. Najprej se registriraj v aplikaciji in ponovno zaženi skript.', v_owner_email;
            RETURN;
        END IF;
    ELSE
        SELECT count(*) INTO v_user_count FROM auth.users;
        IF v_user_count = 1 THEN
            SELECT id INTO v_owner_id FROM auth.users LIMIT 1;
        ELSIF v_user_count = 0 THEN
            RAISE NOTICE 'V auth.users še ni nobenega uporabnika. Najprej se registriraj v aplikaciji, nato ponovno zaženi ta skript za migracijo obstoječih podatkov.';
            RETURN;
        ELSE
            RAISE NOTICE 'V auth.users je več uporabnikov (%). Nastavi v_owner_email zgoraj in ponovno zaženi skript za migracijo zapuščenih vrstic (user_id IS NULL).', v_user_count;
            RETURN;
        END IF;
    END IF;

    UPDATE public.profiles          SET user_id = v_owner_id WHERE user_id IS NULL;
    GET DIAGNOSTICS v_cnt_prof = ROW_COUNT;

    UPDATE public.workouts          SET user_id = v_owner_id WHERE user_id IS NULL;
    GET DIAGNOSTICS v_cnt_work = ROW_COUNT;

    UPDATE public.routes            SET user_id = v_owner_id WHERE user_id IS NULL;
    GET DIAGNOSTICS v_cnt_rout = ROW_COUNT;

    UPDATE public.interval_programs SET user_id = v_owner_id WHERE user_id IS NULL;
    GET DIAGNOSTICS v_cnt_prog = ROW_COUNT;

    RAISE NOTICE 'Migracija zaključena za user_id=%: profiles=%, workouts=%, routes=%, interval_programs=%',
        v_owner_id, v_cnt_prof, v_cnt_work, v_cnt_rout, v_cnt_prog;

    -- Če ni več nobene vrstice z user_id IS NULL, samodejno zakleni NOT NULL
    IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE user_id IS NULL) THEN
        ALTER TABLE public.profiles ALTER COLUMN user_id SET NOT NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.workouts WHERE user_id IS NULL) THEN
        ALTER TABLE public.workouts ALTER COLUMN user_id SET NOT NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.routes WHERE user_id IS NULL) THEN
        ALTER TABLE public.routes ALTER COLUMN user_id SET NOT NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.interval_programs WHERE user_id IS NULL) THEN
        ALTER TABLE public.interval_programs ALTER COLUMN user_id SET NOT NULL;
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 6. TABELA workout_samples (5-sekundni časovni vzorci vadbe za grafe in TCX/FIT)
--    1 vrstica na vadbo (jsonb polje kompaktnih vzorcev: {t, s, i, h, d}),
--    da ostane tabela workouts hitra in lahka pri branju seznama zgodovine.
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_workout_id_type text;
BEGIN
    SELECT format_type(a.atttypid, a.atttypmod)
    INTO v_workout_id_type
    FROM pg_attribute a
    JOIN pg_class c ON c.oid = a.attrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'workouts'
      AND a.attname = 'id'
      AND NOT a.attisdropped
    LIMIT 1;

    IF v_workout_id_type IS NULL THEN
        v_workout_id_type := 'bigint';
    END IF;

    EXECUTE format($sql$
        CREATE TABLE IF NOT EXISTS public.workout_samples (
            workout_id %s PRIMARY KEY REFERENCES public.workouts(id) ON DELETE CASCADE,
            user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
            sample_interval_sec smallint NOT NULL DEFAULT 5,
            samples jsonb NOT NULL DEFAULT '[]'::jsonb,
            created_at timestamptz NOT NULL DEFAULT now()
        )
    $sql$, v_workout_id_type);
END $$;

CREATE INDEX IF NOT EXISTS idx_workout_samples_user_id ON public.workout_samples (user_id);

REVOKE ALL ON TABLE public.workout_samples FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.workout_samples TO authenticated;

ALTER TABLE public.workout_samples ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "workout_samples_select_own" ON public.workout_samples;
DROP POLICY IF EXISTS "workout_samples_insert_own" ON public.workout_samples;
DROP POLICY IF EXISTS "workout_samples_update_own" ON public.workout_samples;
DROP POLICY IF EXISTS "workout_samples_delete_own" ON public.workout_samples;

CREATE POLICY "workout_samples_select_own"
    ON public.workout_samples FOR SELECT TO authenticated
    USING (auth.uid() = user_id);

CREATE POLICY "workout_samples_insert_own"
    ON public.workout_samples FOR INSERT TO authenticated
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "workout_samples_update_own"
    ON public.workout_samples FOR UPDATE TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "workout_samples_delete_own"
    ON public.workout_samples FOR DELETE TO authenticated
    USING (auth.uid() = user_id);


-- ----------------------------------------------------------------------------
-- 7. gravity_pct in impact_saved_kg nista več obvezna (aplikacija ju ne pošilja)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'workouts' AND column_name = 'gravity_pct'
    ) THEN
        EXECUTE 'ALTER TABLE public.workouts ALTER COLUMN gravity_pct DROP NOT NULL';
    END IF;
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'workouts' AND column_name = 'impact_saved_kg'
    ) THEN
        EXECUTE 'ALTER TABLE public.workouts ALTER COLUMN impact_saved_kg DROP NOT NULL';
    END IF;
END $$;
