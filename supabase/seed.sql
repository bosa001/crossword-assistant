-- =============================================================================
-- Seed Data for Crossword Assistant (Matches Frontend Mock Catalog)
-- Run AFTER migrations 0001 through 0004. Idempotent (safe to re-run).
-- =============================================================================

BEGIN;

-- Deterministic UUID mapping for sample accounts:
--   00000000-0000-4000-8000-000000000001 = LexiconWizard (paid, superadmin/admin)
--   00000000-0000-4000-8000-000000000002 = VocabPro (paid, editor/editor)
--   00000000-0000-4000-8000-000000000003 = WordExplorer (free, user/user)
--   00000000-0000-4000-8000-000000000004 = PuzzleGuru (free, user/editor)
--   00000000-0000-4000-8000-000000000005 = SynonymNinja (free, user/user)
--   00000000-0000-4000-8000-000000000006 = Sam_WordNerd (free, user/user)
--   00000000-0000-4000-8000-000000000007 = sandi.klemencic (free, editor/editor)
--   00000000-0000-4000-8000-000000000008 = AlexMorgan (free, user/user)
--   00000000-0000-4000-8000-000000000009 = JaneDoe (free, user/user)
--   00000000-0000-4000-8000-000000000010 = ChrisP (free, user/user)
--   00000000-0000-4000-8000-000000000011 = PuzzleMaster (free, user/user)

-- -----------------------------------------------------------------------------
-- 1. Seed Supabase Auth Users + Profiles (when auth.users is accessible)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'auth' AND table_name = 'users'
  ) THEN
    INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at, email_confirmed_at)
    VALUES
      ('00000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'lex.wizard@example.com', '{"nickname":"LexiconWizard"}'::jsonb, '2026-09-01T10:00:00Z', '2026-09-01T10:00:00Z', '2026-09-01T10:00:00Z'),
      ('00000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'vocab.pro@example.com', '{"nickname":"VocabPro"}'::jsonb, '2026-09-14T12:30:00Z', '2026-09-14T12:30:00Z', '2026-09-14T12:30:00Z'),
      ('00000000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'explorer88@example.com', '{"nickname":"WordExplorer"}'::jsonb, '2026-10-03T09:15:00Z', '2026-10-03T09:15:00Z', '2026-10-03T09:15:00Z'),
      ('00000000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'guru.puzzle@example.com', '{"nickname":"PuzzleGuru"}'::jsonb, '2026-10-19T15:40:00Z', '2026-10-19T15:40:00Z', '2026-10-19T15:40:00Z'),
      ('00000000-0000-4000-8000-000000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ninja.synonym@example.com', '{"nickname":"SynonymNinja"}'::jsonb, '2026-11-05T18:20:00Z', '2026-11-05T18:20:00Z', '2026-11-05T18:20:00Z'),
      ('00000000-0000-4000-8000-000000000006', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sam@crossword-assistant.app', '{"nickname":"Sam_WordNerd"}'::jsonb, '2026-11-12T11:00:00Z', '2026-11-12T11:00:00Z', '2026-11-12T11:00:00Z'),
      ('00000000-0000-4000-8000-000000000007', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sandi.klemencic@gmail.com', '{"nickname":"sandi.klemencic"}'::jsonb, '2026-11-15T10:00:00Z', '2026-11-15T10:00:00Z', '2026-11-15T10:00:00Z'),
      ('00000000-0000-4000-8000-000000000008', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'alex.morgan@example.com', '{"nickname":"AlexMorgan"}'::jsonb, '2026-11-16T09:00:00Z', '2026-11-16T09:00:00Z', '2026-11-16T09:00:00Z'),
      ('00000000-0000-4000-8000-000000000009', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'jane.doe@example.com', '{"nickname":"JaneDoe"}'::jsonb, '2026-11-17T09:00:00Z', '2026-11-17T09:00:00Z', '2026-11-17T09:00:00Z'),
      ('00000000-0000-4000-8000-000000000010', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'chris.p@example.com', '{"nickname":"ChrisP"}'::jsonb, '2026-11-18T09:00:00Z', '2026-11-18T09:00:00Z', '2026-11-18T09:00:00Z'),
      ('00000000-0000-4000-8000-000000000011', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'puzzle.master@example.com', '{"nickname":"PuzzleMaster"}'::jsonb, '2026-11-19T09:00:00Z', '2026-11-19T09:00:00Z', '2026-11-19T09:00:00Z')
    ON CONFLICT (id) DO NOTHING;
  END IF;
END
$$;

INSERT INTO public.profiles (
  id, nickname, email, default_language_code, plan_tier, dictionary_role, forum_role, is_superadmin, created_at
)
VALUES
  ('00000000-0000-4000-8000-000000000001', 'LexiconWizard', 'lex.wizard@example.com', 'en', 'paid', 'admin', 'admin', TRUE, '2026-09-01T10:00:00Z'),
  ('00000000-0000-4000-8000-000000000002', 'VocabPro', 'vocab.pro@example.com', 'sl', 'paid', 'editor', 'editor', FALSE, '2026-09-14T12:30:00Z'),
  ('00000000-0000-4000-8000-000000000003', 'WordExplorer', 'explorer88@example.com', 'en', 'free', 'user', 'user', FALSE, '2026-10-03T09:15:00Z'),
  ('00000000-0000-4000-8000-000000000004', 'PuzzleGuru', 'guru.puzzle@example.com', 'en', 'free', 'user', 'editor', FALSE, '2026-10-19T15:40:00Z'),
  ('00000000-0000-4000-8000-000000000005', 'SynonymNinja', 'ninja.synonym@example.com', 'en', 'free', 'user', 'user', FALSE, '2026-11-05T18:20:00Z'),
  ('00000000-0000-4000-8000-000000000006', 'Sam_WordNerd', 'sam@crossword-assistant.app', 'en', 'free', 'user', 'user', FALSE, '2026-11-12T11:00:00Z'),
  ('00000000-0000-4000-8000-000000000007', 'sandi.klemencic', 'sandi.klemencic@gmail.com', 'sl', 'free', 'editor', 'editor', FALSE, '2026-11-15T10:00:00Z'),
  ('00000000-0000-4000-8000-000000000008', 'AlexMorgan', 'alex.morgan@example.com', 'en', 'free', 'user', 'user', FALSE, '2026-11-16T09:00:00Z'),
  ('00000000-0000-4000-8000-000000000009', 'JaneDoe', 'jane.doe@example.com', 'en', 'free', 'user', 'user', FALSE, '2026-11-17T09:00:00Z'),
  ('00000000-0000-4000-8000-000000000010', 'ChrisP', 'chris.p@example.com', 'en', 'free', 'user', 'user', FALSE, '2026-11-18T09:00:00Z'),
  ('00000000-0000-4000-8000-000000000011', 'PuzzleMaster', 'puzzle.master@example.com', 'en', 'free', 'user', 'user', FALSE, '2026-11-19T09:00:00Z')
ON CONFLICT (id) DO UPDATE SET
  nickname = EXCLUDED.nickname,
  email = EXCLUDED.email,
  plan_tier = EXCLUDED.plan_tier,
  dictionary_role = EXCLUDED.dictionary_role,
  forum_role = EXCLUDED.forum_role,
  is_superadmin = EXCLUDED.is_superadmin;

-- -----------------------------------------------------------------------------
-- 2. Languages & Dictionary Settings
-- -----------------------------------------------------------------------------
INSERT INTO public.languages (id, code, name, native_name, is_active, freq_med_threshold, freq_high_threshold)
VALUES
  (1, 'en', 'English', 'English', TRUE, 55, 140),
  (2, 'sl', 'Slovenian', 'Slovenščina', TRUE, 40, 110)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  native_name = EXCLUDED.native_name,
  is_active = EXCLUDED.is_active,
  freq_med_threshold = EXCLUDED.freq_med_threshold,
  freq_high_threshold = EXCLUDED.freq_high_threshold;

INSERT INTO public.dictionary_settings (id, rolling_window_days, updated_by_id)
VALUES (1, 30, '00000000-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 3. Dictionary Words (26 Core Words) & Meanings + Word of the Day
-- -----------------------------------------------------------------------------
INSERT INTO public.words (id, word, language_code, status, rolling_hits_30d, created_by_id)
VALUES
  (1,  'Serendipity', 'en', 'approved', 210, '00000000-0000-4000-8000-000000000001'),
  (2,  'Ephemeral',   'en', 'approved',  95, '00000000-0000-4000-8000-000000000001'),
  (3,  'Mellifluous', 'en', 'approved',  32, '00000000-0000-4000-8000-000000000001'),
  (4,  'Siren',       'en', 'approved', 165, '00000000-0000-4000-8000-000000000001'),
  (5,  'Sore',        'en', 'approved',  78, '00000000-0000-4000-8000-000000000001'),
  (6,  'Word',        'en', 'approved', 260, '00000000-0000-4000-8000-000000000001'),
  (7,  'Ward',        'en', 'approved',  88, '00000000-0000-4000-8000-000000000001'),
  (8,  'Enigma',      'en', 'approved', 148, '00000000-0000-4000-8000-000000000001'),
  (9,  'Naključje',   'sl', 'approved', 135, '00000000-0000-4000-8000-000000000002'),
  (10, 'Križanka',    'sl', 'approved', 190, '00000000-0000-4000-8000-000000000002'),
  (11, 'Uganka',      'sl', 'approved',  92, '00000000-0000-4000-8000-000000000002'),
  (12, 'Beseda',      'sl', 'approved', 175, '00000000-0000-4000-8000-000000000002'),
  (13, 'Svetloba',    'sl', 'approved',  64, '00000000-0000-4000-8000-000000000002'),
  (14, 'Modrost',     'sl', 'approved',  35, '00000000-0000-4000-8000-000000000002'),
  (15, 'Wind',        'en', 'approved', 142, '00000000-0000-4000-8000-000000000001'),
  (16, 'Wand',        'en', 'approved',  62, '00000000-0000-4000-8000-000000000001'),
  (17, 'Wild',        'en', 'approved', 118, '00000000-0000-4000-8000-000000000001'),
  (18, 'Wood',        'en', 'approved', 155, '00000000-0000-4000-8000-000000000001'),
  (19, 'Weld',        'en', 'approved',  44, '00000000-0000-4000-8000-000000000001'),
  (20, 'Woad',        'en', 'approved',  12, '00000000-0000-4000-8000-000000000001'),
  (21, 'Weed',        'en', 'approved',  73, '00000000-0000-4000-8000-000000000001'),
  (22, 'Wren',        'en', 'approved',  49, '00000000-0000-4000-8000-000000000001'),
  (23, 'Wave',        'en', 'approved', 162, '00000000-0000-4000-8000-000000000001'),
  (24, 'Wake',        'en', 'approved',  98, '00000000-0000-4000-8000-000000000001'),
  (25, 'Znanje',      'sl', 'approved', 145, '00000000-0000-4000-8000-000000000002'),
  (26, 'Miza',        'sl', 'approved', 120, '00000000-0000-4000-8000-000000000002')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.word_meanings (id, word_id, meaning, status, created_by_id)
VALUES
  (101, 1,  'The occurrence and development of events by chance in a happy or beneficial way.', 'approved', '00000000-0000-4000-8000-000000000001'),
  (102, 1,  'Good fortune; lucky discovery.', 'approved', '00000000-0000-4000-8000-000000000001'),
  (103, 2,  'Lasting for a very short time.', 'approved', '00000000-0000-4000-8000-000000000001'),
  (104, 2,  '(of a plant) having a very short life cycle.', 'approved', '00000000-0000-4000-8000-000000000001'),
  (105, 3,  '(of a voice or words) sweet or musical; pleasant to hear.', 'approved', '00000000-0000-4000-8000-000000000001'),
  (106, 3,  'Flowing with honey.', 'approved', '00000000-0000-4000-8000-000000000001'),
  (107, 4,  'A device that makes a loud prolonged warning sound.', 'approved', '00000000-0000-4000-8000-000000000001'),
  (108, 4,  'A mythical creature who lured sailors.', 'approved', '00000000-0000-4000-8000-000000000001'),
  (109, 5,  'Painful or aching.', 'approved', '00000000-0000-4000-8000-000000000001'),
  (110, 6,  'A single distinct meaningful element of speech or writing.', 'approved', '00000000-0000-4000-8000-000000000001'),
  (111, 7,  'A separate room in a hospital, typically one allocated to a particular type of patient.', 'approved', '00000000-0000-4000-8000-000000000001'),
  (112, 8,  'A person or thing that is mysterious or difficult to understand.', 'approved', '00000000-0000-4000-8000-000000000001'),
  (201, 9,  'Nepričakovan, nenačrtovan dogodek ali srečna okoliščina.', 'approved', '00000000-0000-4000-8000-000000000002'),
  (202, 10, 'Besedna uganka z mrežo polj, v katera vpisujemo črke.', 'approved', '00000000-0000-4000-8000-000000000002'),
  (203, 11, 'Vprašanje ali naloga, ki zahteva domiselno rešitev.', 'approved', '00000000-0000-4000-8000-000000000002'),
  (204, 12, 'Osnovna pomenska enota jezika, sestavljena iz glasov ali črk.', 'approved', '00000000-0000-4000-8000-000000000002'),
  (205, 13, 'Naravno ali umetno sevanje, ki omogoča vid.', 'approved', '00000000-0000-4000-8000-000000000002'),
  (206, 14, 'Globoko življenjsko znanje in preudarnost.', 'approved', '00000000-0000-4000-8000-000000000002'),
  (207, 15, 'The perceptible natural movement of the air.', 'approved', '00000000-0000-4000-8000-000000000001'),
  (208, 16, 'A slender rod used by a magician or fairy.', 'approved', '00000000-0000-4000-8000-000000000001'),
  (209, 17, 'Living or growing in the natural environment; not domesticated.', 'approved', '00000000-0000-4000-8000-000000000001'),
  (210, 18, 'The hard fibrous material forming the trunk and branches of a tree.', 'approved', '00000000-0000-4000-8000-000000000001'),
  (211, 19, 'Join together metal parts by heating the surfaces to the point of melting.', 'approved', '00000000-0000-4000-8000-000000000001'),
  (212, 20, 'A yellow-flowered European plant yielding blue dye.', 'approved', '00000000-0000-4000-8000-000000000001'),
  (213, 21, 'A wild plant growing where it is not wanted.', 'approved', '00000000-0000-4000-8000-000000000001'),
  (214, 22, 'A small short-winged songbird.', 'approved', '00000000-0000-4000-8000-000000000001'),
  (215, 23, 'A long body of water curling into an arched form and breaking on the shore.', 'approved', '00000000-0000-4000-8000-000000000001'),
  (216, 24, 'Emerge or cause to emerge from sleep; stop sleeping.', 'approved', '00000000-0000-4000-8000-000000000001'),
  (217, 25, 'Dejstva, informacije in veščine, pridobljene z izkušnjami ali učenjem.', 'approved', '00000000-0000-4000-8000-000000000002'),
  (218, 26, 'Kos pohištva z ravno ploščo na nogah.', 'approved', '00000000-0000-4000-8000-000000000002')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.word_of_the_day (active_date, language_code, word_id, word, meaning_en, meaning_sl)
VALUES (
  CURRENT_DATE,
  'en',
  1,
  'SERENDIPITY',
  'The occurrence and development of events by chance in a happy or beneficial way.',
  'Srečno naključje; odkritje nečesa dragocenega ali prijetnega po naključju.'
)
ON CONFLICT (active_date, language_code) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 4. Dictionary Submissions (Triggers auto-insert approved words Journey & Točka)
-- -----------------------------------------------------------------------------
INSERT INTO public.dictionary_submissions (
  id, type, word, language_code, meaning, status, submitted_by_id, existing_word_id, created_at
)
VALUES
  (1001, 'WORD',    'Journey',  'en', 'The act of traveling from one place to another.', 'approved', '00000000-0000-4000-8000-000000000001', NULL, '2026-11-18T10:15:00Z'),
  (1002, 'MEANING', 'Plant',    'en', 'A living organism of the kind exemplified by trees, shrubs, and herbs.', 'pending', '00000000-0000-4000-8000-000000000003', NULL, '2026-12-01T14:20:00Z'),
  (1003, 'MEANING', 'Miza',     'sl', 'Skupina ljudi, ki sedi za skupnim omizjem.', 'pending', '00000000-0000-4000-8000-000000000002', 26,   '2026-12-02T08:30:00Z'),
  (1004, 'WORD',    'Točka',    'sl', 'Določeno mesto v prostoru ali ločilo na koncu povedi.', 'approved', '00000000-0000-4000-8000-000000000006', NULL, '2026-12-01T09:10:00Z'),
  (1005, 'WORD',    'Quixotic', 'en', 'Exceedingly idealistic; unrealistic and impractical.', 'declined', '00000000-0000-4000-8000-000000000005', NULL, '2026-11-28T16:45:00Z'),
  (1006, 'WORD',    'Zvezda',   'sl', 'Svetleče nebesno telo iz žarečega plina.', 'pending', '00000000-0000-4000-8000-000000000006', NULL, '2026-12-02T07:05:00Z')
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 5. User Groups & Members
-- -----------------------------------------------------------------------------
INSERT INTO public.user_groups (id, owner_id, name, description, created_at, updated_at)
VALUES
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000006', 'Crossword Club', 'Regular collaborators for themed puzzle reviews and clue workshops.', '2026-11-25T10:00:00Z', '2026-11-25T10:00:00Z'),
  ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000006', 'Slovenian Solvers', 'Slovenian crossword vocabulary & clue discussion circle.', '2026-11-28T14:30:00Z', '2026-11-28T14:30:00Z'),
  ('10000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 'Editorial Team', 'Forum moderators and dictionary editors.', '2026-11-20T09:00:00Z', '2026-11-20T09:00:00Z')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.user_group_members (group_id, user_id)
VALUES
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002'),
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000004'),
  ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000002'),
  ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003'),
  ('10000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000002'),
  ('10000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000004')
ON CONFLICT (group_id, user_id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 6. Forum Categories, Topics, Private Invitations & Posts
-- -----------------------------------------------------------------------------
INSERT INTO public.forum_categories (id, slug, language_code, name_en, name_sl, description_en, description_sl, sort_order)
VALUES
  (1, 'crossword',          'en', 'Crossword',          'Križanke',           'General crossword strategies, grids, and daily challenges.', 'Splošne strategije reševanja križank in dnevni izzivi.', 1),
  (2, 'puzzles-help',       'en', 'Puzzles Help',       'Pomoč pri ugankah',  'Stuck on a clue? Ask the community for hints and patterns.', 'Se ti je zataknilo pri namigu? Vprašaj skupnost za pomoč.', 2),
  (3, 'feedback',           'en', 'Feedback',           'Predlogi in mnenja', 'Feature requests, bug reports, and dictionary suggestions.', 'Predlogi za izboljšave, prijave napak in predlogi za slovar.', 3),
  (4, 'lounge',             'en', 'Lounge',             'Sproščeni kotiček',  'Off-topic chats about books, wordplay, and hobbies.', 'Sproščeni pogovori o knjigah, besednih igrah in hobijih.', 4),
  (5, 'general-discussion', 'en', 'General Discussion', 'Splošna razprava',   'Announcements and community conversations.', 'Obvestila in splošne razprave skupnosti.', 5),
  (6, 'crossword',          'sl', 'Crossword (SL)',     'Križanke (SL)',      'Slovenian crossword strategies, grids, and daily challenges.', 'Slovenske strategije reševanja križank in dnevni izzivi.', 6),
  (7, 'puzzles-help',       'sl', 'Puzzles Help (SL)',  'Pomoč pri ugankah (SL)', 'Ask for hints on Slovenian clues and crossword patterns.', 'Vprašaj skupnost za namige pri slovenskih ugankah.', 7)
ON CONFLICT (id) DO UPDATE
  SET language_code = EXCLUDED.language_code;

INSERT INTO public.forum_topics (
  id, category_id, title, description, created_by, created_by_id, visibility, is_pinned, is_locked, created_at
)
VALUES
  (101, 1, 'General Crossword Discussion', 'A place to discuss anything related to crossword puzzles, solving strategies, and daily challenges.', 'AlexMorgan', '00000000-0000-4000-8000-000000000008', 'public', TRUE, FALSE, '2026-11-20T09:00:00Z'),
  (102, 3, 'Bug Report & Search Tips', 'Share observations about wildcard patterns, Word of the Day clues, or anything unexpected in search.', 'JaneDoe', '00000000-0000-4000-8000-000000000009', 'public', FALSE, FALSE, '2026-11-24T11:20:00Z'),
  (103, 2, 'Tips for Advanced Filters', 'How do you combine excluded letters with word length and 30-day frequency filters?', 'ChrisP', '00000000-0000-4000-8000-000000000010', 'public', FALSE, FALSE, '2026-11-25T15:10:00Z'),
  (104, 5, 'Community Word Suggestions', 'Coordinate bilingual Slovenian and English crossword staples to expand the community dictionary.', 'Sam_WordNerd', '00000000-0000-4000-8000-000000000006', 'public', FALSE, FALSE, '2026-11-26T08:40:00Z'),
  (105, 3, 'Dark Mode & UI Feedback', 'Share thoughts on readability, warm gold contrast in dark mode, and upcoming workspace tools.', 'PuzzleMaster', '00000000-0000-4000-8000-000000000011', 'public', FALSE, FALSE, '2026-11-22T13:05:00Z'),
  (106, 2, 'Weekly Sunday Crossword Help', 'Need a second pair of eyes on tricky Sunday themes or cryptic wordplay? Drop your pattern here.', 'VocabPro', '00000000-0000-4000-8000-000000000002', 'public', FALSE, FALSE, '2026-11-28T10:00:00Z'),
  (107, 4, 'Off-Topic Lounge', 'Chat about books, word games, etymology trivia, or anything outside the crossword grid.', 'LexiconWizard', '00000000-0000-4000-8000-000000000001', 'public', FALSE, TRUE, '2026-11-21T17:30:00Z'),
  (108, 5, 'Editorial Wordpack Planning', 'Private invitation-only thread for reviewing upcoming bilingual crossword packs with selected contributors.', 'LexiconWizard', '00000000-0000-4000-8000-000000000001', 'private', FALSE, FALSE, '2026-11-29T08:00:00Z')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.forum_topic_invitations (topic_id, user_id, invited_by_id, created_at)
VALUES
  (108, '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', '2026-11-29T08:05:00Z'),
  (108, '00000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000001', '2026-11-29T08:05:00Z')
ON CONFLICT (topic_id, user_id) DO NOTHING;

INSERT INTO public.forum_posts (
  id, topic_id, created_by, created_by_id, content, reply_to_post_id, created_at
)
VALUES
  (5001, 101, 'JaneDoe',       '00000000-0000-4000-8000-000000000009', 'For weekend grids, I usually scan all the clues first for fill-in-the-blank entries or proper nouns. Building one corner early helps unlock tricky crossings!', NULL, '2026-11-21T10:00:00Z'),
  (5002, 101, 'ChrisP',        '00000000-0000-4000-8000-000000000010', 'Taking a short break and returning with fresh eyes always works wonders when two crossing clues feel impossible.', NULL, '2026-11-23T14:15:00Z'),
  (5003, 101, 'PuzzleMaster',  '00000000-0000-4000-8000-000000000011', 'I also love searching **meaning keywords** alongside exact word length when I have zero letters filled in yet.', NULL, '2026-11-26T09:45:00Z'),
  (5004, 101, 'Sam_WordNerd',  '00000000-0000-4000-8000-000000000006', 'Completely agree with @PuzzleMaster! Combining `?` wildcards with excluded letters makes narrowing 5-letter clues effortless.', 5003, '2026-11-29T16:20:00Z'),
  (5005, 101, 'LexiconWizard', '00000000-0000-4000-8000-000000000001', 'Has anyone tried solving from the bottom-right corner upwards? Surprisingly effective for breaking habitual blind spots.', NULL, '2026-12-01T11:30:00Z'),
  (5006, 101, 'AlexMorgan',    '00000000-0000-4000-8000-000000000008', 'Can anyone find a 7-letter word with ''q'' but no ''u'' for today''s bonus clue?', NULL, '2026-12-02T10:15:00Z'),
  (5007, 102, 'AlexMorgan',    '00000000-0000-4000-8000-000000000008', 'Tip: when you include `*` or `?`, search intentionally matches *words only* so clue descriptions don''t pollute pattern results.', NULL, '2026-11-25T09:00:00Z'),
  (5008, 102, 'JaneDoe',       '00000000-0000-4000-8000-000000000009', 'The Word of the Day was a tough one today, great pick!', NULL, '2026-12-02T07:30:00Z'),
  (5009, 103, 'VocabPro',      '00000000-0000-4000-8000-000000000002', 'Enter comma-separated letters in *Excluded words or letters* (e.g. `x, y, z`) and pair it with **Word Length**.', NULL, '2026-11-27T12:10:00Z'),
  (5010, 103, 'ChrisP',        '00000000-0000-4000-8000-000000000010', 'How do you combine excluded letters with length when using fuzzy suggestions?', NULL, '2026-12-01T19:45:00Z'),
  (5011, 104, 'VocabPro',      '00000000-0000-4000-8000-000000000002', 'Remember that if a word already exists in **Manage Dictionary**, you can submit an extra meaning directly without creating a duplicate entry.', NULL, '2026-11-28T10:30:00Z'),
  (5012, 104, 'Sam_WordNerd',  '00000000-0000-4000-8000-000000000006', 'Added 5 new Slovenian crossword staples today!', NULL, '2026-12-01T14:00:00Z'),
  (5013, 105, 'WordExplorer',  '00000000-0000-4000-8000-000000000003', 'Switching between EN and SL while keeping dark mode active works super smoothly.', NULL, '2026-11-24T18:00:00Z'),
  (5014, 105, 'PuzzleMaster',  '00000000-0000-4000-8000-000000000011', 'Love the warm gold contrast in dark mode.', NULL, '2026-11-30T16:10:00Z'),
  (5015, 106, 'WordExplorer',  '00000000-0000-4000-8000-000000000003', 'Looking for a 9-letter English word meaning *happy chance discovery* — found `Serendipity`? Wait, that''s 11 letters, turns out my grid had two words merged!', NULL, '2026-11-29T18:00:00Z'),
  (5016, 107, 'LexiconWizard', '00000000-0000-4000-8000-000000000001', 'This archive lounge thread is locked as a reference example of locked-topic behavior.', NULL, '2026-11-27T12:00:00Z'),
  (5017, 108, 'VocabPro',      '00000000-0000-4000-8000-000000000002', 'Welcome @Sam_WordNerd! Let''s review the December Slovenian theme words here before publishing.', NULL, '2026-11-30T09:15:00Z')
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 7. Reactions, Bookmarks, Favorites, Flags, Moderation Logs & Notifications
-- -----------------------------------------------------------------------------
INSERT INTO public.forum_post_reactions (post_id, user_id, reaction_type)
VALUES
  (5001, '00000000-0000-4000-8000-000000000008', 'like'),
  (5001, '00000000-0000-4000-8000-000000000010', 'like'),
  (5001, '00000000-0000-4000-8000-000000000002', 'like'),
  (5001, '00000000-0000-4000-8000-000000000006', 'helpful'),
  (5001, '00000000-0000-4000-8000-000000000008', 'helpful'),
  (5002, '00000000-0000-4000-8000-000000000009', 'like'),
  (5002, '00000000-0000-4000-8000-000000000006', 'like'),
  (5002, '00000000-0000-4000-8000-000000000008', 'celebrate'),
  (5003, '00000000-0000-4000-8000-000000000008', 'like'),
  (5003, '00000000-0000-4000-8000-000000000009', 'like'),
  (5003, '00000000-0000-4000-8000-000000000010', 'like'),
  (5003, '00000000-0000-4000-8000-000000000001', 'like'),
  (5003, '00000000-0000-4000-8000-000000000002', 'helpful'),
  (5003, '00000000-0000-4000-8000-000000000006', 'helpful'),
  (5003, '00000000-0000-4000-8000-000000000001', 'insightful'),
  (5003, '00000000-0000-4000-8000-000000000002', 'insightful'),
  (5004, '00000000-0000-4000-8000-000000000011', 'like'),
  (5004, '00000000-0000-4000-8000-000000000002', 'helpful'),
  (5004, '00000000-0000-4000-8000-000000000001', 'helpful'),
  (5004, '00000000-0000-4000-8000-000000000011', 'insightful'),
  (5004, '00000000-0000-4000-8000-000000000008', 'insightful'),
  (5004, '00000000-0000-4000-8000-000000000002', 'celebrate'),
  (5005, '00000000-0000-4000-8000-000000000002', 'like'),
  (5005, '00000000-0000-4000-8000-000000000006', 'insightful'),
  (5011, '00000000-0000-4000-8000-000000000006', 'like'),
  (5011, '00000000-0000-4000-8000-000000000001', 'helpful'),
  (5011, '00000000-0000-4000-8000-000000000001', 'insightful'),
  (5011, '00000000-0000-4000-8000-000000000006', 'insightful'),
  (5012, '00000000-0000-4000-8000-000000000001', 'like'),
  (5012, '00000000-0000-4000-8000-000000000002', 'like'),
  (5012, '00000000-0000-4000-8000-000000000001', 'celebrate')
ON CONFLICT (post_id, user_id, reaction_type) DO NOTHING;

INSERT INTO public.forum_post_bookmarks (post_id, user_id)
VALUES
  (5003, '00000000-0000-4000-8000-000000000006'),
  (5009, '00000000-0000-4000-8000-000000000006'),
  (5004, '00000000-0000-4000-8000-000000000001')
ON CONFLICT (post_id, user_id) DO NOTHING;

INSERT INTO public.forum_topic_favorites (topic_id, user_id)
VALUES
  (101, '00000000-0000-4000-8000-000000000006'),
  (103, '00000000-0000-4000-8000-000000000006')
ON CONFLICT (topic_id, user_id) DO NOTHING;

INSERT INTO public.forum_post_flags (
  id, post_id, topic_id, reported_by_id, reason, details, status, created_at
)
VALUES (
  7001, 5015, 106, '00000000-0000-4000-8000-000000000006',
  'off_topic', 'Check if this clue belongs in Crossword category instead.', 'open', '2026-12-01T10:00:00Z'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.forum_moderation_logs (
  id, action, actor_id, topic_id, topic_title_snapshot, details, created_at
)
VALUES
  (9001, 'pin',  '00000000-0000-4000-8000-000000000002', 101, 'General Crossword Discussion', 'Pinned community welcome thread to the top of the topic list.', '2026-11-21T08:30:00Z'),
  (9002, 'lock', '00000000-0000-4000-8000-000000000001', 107, 'Off-Topic Lounge', 'Locked archive thread for reference.', '2026-11-27T12:05:00Z')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.forum_notifications (
  id, recipient_user_id, type, actor_id, topic_id, post_id, excerpt, is_read, created_at
)
VALUES
  ('20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000006', 'mention', '00000000-0000-4000-8000-000000000002', 108, 5017, 'Welcome @Sam_WordNerd! Let''s review the December Slovenian theme words here before publishing.', FALSE, '2026-11-30T09:15:00Z'),
  ('20000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000006', 'private_invite', '00000000-0000-4000-8000-000000000001', 108, NULL, NULL, FALSE, '2026-11-29T08:05:00Z'),
  ('20000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000011', 'reply', '00000000-0000-4000-8000-000000000006', 101, 5004, 'Completely agree with @PuzzleMaster! Combining `?` wildcards with excluded letters makes narrowing 5-letter clues effortless.', FALSE, '2026-11-29T16:20:00Z')
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 8. Synchronize Serial Sequences After Explicit Seed IDs
-- -----------------------------------------------------------------------------
SELECT setval(pg_get_serial_sequence('public.languages', 'id'), COALESCE((SELECT MAX(id) FROM public.languages), 1), TRUE);
SELECT setval(pg_get_serial_sequence('public.words', 'id'), COALESCE((SELECT MAX(id) FROM public.words), 1), TRUE);
SELECT setval(pg_get_serial_sequence('public.word_meanings', 'id'), COALESCE((SELECT MAX(id) FROM public.word_meanings), 1), TRUE);
SELECT setval(pg_get_serial_sequence('public.dictionary_submissions', 'id'), COALESCE((SELECT MAX(id) FROM public.dictionary_submissions), 1), TRUE);
SELECT setval(pg_get_serial_sequence('public.forum_categories', 'id'), COALESCE((SELECT MAX(id) FROM public.forum_categories), 1), TRUE);
SELECT setval(pg_get_serial_sequence('public.forum_topics', 'id'), COALESCE((SELECT MAX(id) FROM public.forum_topics), 1), TRUE);
SELECT setval(pg_get_serial_sequence('public.forum_posts', 'id'), COALESCE((SELECT MAX(id) FROM public.forum_posts), 1), TRUE);
SELECT setval(pg_get_serial_sequence('public.forum_post_flags', 'id'), COALESCE((SELECT MAX(id) FROM public.forum_post_flags), 1), TRUE);
SELECT setval(pg_get_serial_sequence('public.forum_moderation_logs', 'id'), COALESCE((SELECT MAX(id) FROM public.forum_moderation_logs), 1), TRUE);

COMMIT;
