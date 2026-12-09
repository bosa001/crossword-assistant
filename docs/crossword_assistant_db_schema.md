# Crossword Assistant V1 (MVP) - Database Schema (Supabase SQL)

## Enable required extensions

```sql
create extension if not exists pg_trgm;
create extension if not exists unaccent;
```

## Table: words

```sql
create table if not exists words (
    id bigserial primary key,
    word text not null unique,
    length int generated always as (char_length(word)) stored,
    frequency int default 0
);

-- Indexes for fast pattern searching
create index if not exists idx_words_word_trgm on words using gin (word gin_trgm_ops);
create index if not exists idx_words_length on words(length);
```

## Table: meanings

## Table: meanings

```sql
create table if not exists meanings (
    id bigserial primary key,
    word_id bigint not null references words(id) on delete cascade,
    meaning text not null
);

-- Full Text Search index on meanings
create index if not exists idx_meanings_meaning_fts
    on meanings
    using gin (to_tsvector('english', meaning));
```

## Example Queries

**1. Pattern Search**

```sql
select word
from words
where word ~ '^.A.E.

## Example Queries

**1. Pattern Search**

```sql
select word
from words
where word ~ '^.A.E.$';
```

**2. Keyword Search (FTS)**

```sql
select w.word, m.definition
from words w
join meanings m on w.id = m.word_id
where to_tsvector('english', m.definition) @@ to_tsquery('poet & english');
```

**3. Combined Search**

```sql
select w.word, m.definition
from words w
join meanings m on w.id = m.word_id
where w.word ~ '^.A.E.

```sql
insert into words (word, frequency)
values ('table', 500), ('bank', 700)
on conflict (word) do nothing;

insert into meanings (word_id, definition, part_of_speech, source)
values
((select id from words where word='table'), 'A piece of furniture with a flat top', 'noun', 'WordNet'),
((select id from words where word='table'), 'To arrange or set down systematically', 'verb', 'WordNet'),
((select id from words where word='bank'), 'The land alongside or sloping down to a river', 'noun', 'WordNet'),
((select id from words where word='bank'), 'A financial institution', 'noun', 'WordNet');
```


  and to_tsvector('english', m.definition) @@ to_tsquery('furniture');
```

**4. Fuzzy Search (Trigram)**

```sql
-- Find words similar to a misspelled word 'teble'
-- The `<->` operator calculates the "distance" between two strings.
-- The `pg_trgm.similarity_threshold` setting can be adjusted.
select
  word,
  1 - (word <-> 'teble') as similarity_score
from words
where word <-> 'teble' < 0.7 -- Lower distance means more similar
order by word <-> 'teble'
limit 10;
```

## Example Import (initial data)

```sql
insert into words (word, frequency)
values ('table', 500), ('bank', 700)
on conflict (word) do nothing;

insert into meanings (word_id, definition, part_of_speech, source)
values
((select id from words where word='table'), 'A piece of furniture with a flat top', 'noun', 'WordNet'),
((select id from words where word='table'), 'To arrange or set down systematically', 'verb', 'WordNet'),
((select id from words where word='bank'), 'The land alongside or sloping down to a river', 'noun', 'WordNet'),
((select id from words where word='bank'), 'A financial institution', 'noun', 'WordNet');
```

;
```

**2. Keyword Search (FTS)**

```sql
select w.word, m.meaning
from words w
join meanings m on w.id = m.word_id
where to_tsvector('english', m.meaning) @@ to_tsquery('poet & english');
```

**3. Combined Search**

```sql
select w.word, m.meaning
from words w
join meanings m on w.id = m.word_id
where w.word ~ '^.A.E.

## Example Queries

**1. Pattern Search**

```sql
select word
from words
where word ~ '^.A.E.$';
```

**2. Keyword Search (FTS)**

```sql
select w.word, m.definition
from words w
join meanings m on w.id = m.word_id
where to_tsvector('english', m.definition) @@ to_tsquery('poet & english');
```

**3. Combined Search**

```sql
select w.word, m.definition
from words w
join meanings m on w.id = m.word_id
where w.word ~ '^.A.E.

```sql
insert into words (word, frequency)
values ('table', 500), ('bank', 700)
on conflict (word) do nothing;

insert into meanings (word_id, definition, part_of_speech, source)
values
((select id from words where word='table'), 'A piece of furniture with a flat top', 'noun', 'WordNet'),
((select id from words where word='table'), 'To arrange or set down systematically', 'verb', 'WordNet'),
((select id from words where word='bank'), 'The land alongside or sloping down to a river', 'noun', 'WordNet'),
((select id from words where word='bank'), 'A financial institution', 'noun', 'WordNet');
```


  and to_tsvector('english', m.definition) @@ to_tsquery('furniture');
```

**4. Fuzzy Search (Trigram)**

```sql
-- Find words similar to a misspelled word 'teble'
-- The `<->` operator calculates the "distance" between two strings.
-- The `pg_trgm.similarity_threshold` setting can be adjusted.
select
  word,
  1 - (word <-> 'teble') as similarity_score
from words
where word <-> 'teble' < 0.7 -- Lower distance means more similar
order by word <-> 'teble'
limit 10;
```

## Example Import (initial data)

```sql
insert into words (word, frequency)
values ('table', 500), ('bank', 700)
on conflict (word) do nothing;

insert into meanings (word_id, definition, part_of_speech, source)
values
((select id from words where word='table'), 'A piece of furniture with a flat top', 'noun', 'WordNet'),
((select id from words where word='table'), 'To arrange or set down systematically', 'verb', 'WordNet'),
((select id from words where word='bank'), 'The land alongside or sloping down to a river', 'noun', 'WordNet'),
((select id from words where word='bank'), 'A financial institution', 'noun', 'WordNet');
```


  and to_tsvector('english', m.meaning) @@ to_tsquery('furniture');
```

**4. Fuzzy Search (Trigram)**

```sql
-- Find words similar to a misspelled word 'teble'
-- The `<->` operator calculates the "distance" between two strings.
-- The `pg_trgm.similarity_threshold` setting can be adjusted.
select
  word,
  1 - (word <-> 'teble') as similarity_score
from words
where word <-> 'teble' < 0.7 -- Lower distance means more similar
order by word <-> 'teble'
limit 10;
```

## Example Import (initial data)

```sql
insert into words (word, frequency)
values ('table', 500), ('bank', 700)
on conflict (word) do nothing;

insert into meanings (word_id, meaning)
values
((select id from words where word='table'), 'A piece of furniture with a flat top'),
((select id from words where word='table'), 'To arrange or set down systematically'),
((select id from words where word='bank'), 'The land alongside or sloping down to a river'),
((select id from words where word='bank'), 'A financial institution');
```

## Example Queries

**1. Pattern Search**

```sql
select word
from words
where word ~ '^.A.E.$';
```

**2. Keyword Search (FTS)**

```sql
select w.word, m.definition
from words w
join meanings m on w.id = m.word_id
where to_tsvector('english', m.definition) @@ to_tsquery('poet & english');
```

**3. Combined Search**

```sql
select w.word, m.definition
from words w
join meanings m on w.id = m.word_id
where w.word ~ '^.A.E.

```sql
insert into words (word, frequency)
values ('table', 500), ('bank', 700)
on conflict (word) do nothing;

insert into meanings (word_id, definition, part_of_speech, source)
values
((select id from words where word='table'), 'A piece of furniture with a flat top', 'noun', 'WordNet'),
((select id from words where word='table'), 'To arrange or set down systematically', 'verb', 'WordNet'),
((select id from words where word='bank'), 'The land alongside or sloping down to a river', 'noun', 'WordNet'),
((select id from words where word='bank'), 'A financial institution', 'noun', 'WordNet');
```


  and to_tsvector('english', m.definition) @@ to_tsquery('furniture');
```

**4. Fuzzy Search (Trigram)**

```sql
-- Find words similar to a misspelled word 'teble'
-- The `<->` operator calculates the "distance" between two strings.
-- The `pg_trgm.similarity_threshold` setting can be adjusted.
select
  word,
  1 - (word <-> 'teble') as similarity_score
from words
where word <-> 'teble' < 0.7 -- Lower distance means more similar
order by word <-> 'teble'
limit 10;
```

## Example Import (initial data)

```sql
insert into words (word, frequency)
values ('table', 500), ('bank', 700)
on conflict (word) do nothing;

insert into meanings (word_id, definition, part_of_speech, source)
values
((select id from words where word='table'), 'A piece of furniture with a flat top', 'noun', 'WordNet'),
((select id from words where word='table'), 'To arrange or set down systematically', 'verb', 'WordNet'),
((select id from words where word='bank'), 'The land alongside or sloping down to a river', 'noun', 'WordNet'),
((select id from words where word='bank'), 'A financial institution', 'noun', 'WordNet');
```

---

## User Groups & Private Forum Access (Planned DB Schema)

When the Supabase PostgreSQL database is introduced, reusable user groups created in `Dashboard -> User Groups` and attached to private forum topics will be backed by the following normalized tables:

### Table: `user_groups`

Stores reusable user-owned groups that can be attached when creating or editing private forum topics.

```sql
create table if not exists user_groups (
    id uuid primary key default gen_random_uuid(),
    owner_id uuid not null references profiles(id) on delete cascade,
    name text not null,
    description text not null default '',
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint chk_user_groups_name_nonempty check (char_length(trim(name)) > 0)
);

-- Prevent duplicate group names for the same owner (case-insensitive)
create unique index if not exists idx_user_groups_owner_name_unique
    on user_groups (owner_id, lower(name));

create index if not exists idx_user_groups_owner_created
    on user_groups (owner_id, created_at desc);
```

### Table: `user_group_members`

Join table mapping each `user_groups` entry to its member `profiles`.

```sql
create table if not exists user_group_members (
    id bigserial primary key,
    group_id uuid not null references user_groups(id) on delete cascade,
    user_id uuid not null references profiles(id) on delete cascade,
    added_at timestamptz not null default now(),
    unique (group_id, user_id)
);

create index if not exists idx_user_group_members_group_id
    on user_group_members (group_id);

create index if not exists idx_user_group_members_user_id
    on user_group_members (user_id);
```

### Table: `forum_topic_allowed_groups`

Connects private `forum_topics` to reusable `user_groups` alongside individual `forum_topic_invitations`.

```sql
create table if not exists forum_topic_allowed_groups (
    id bigserial primary key,
    topic_id bigint not null references forum_topics(id) on delete cascade,
    group_id uuid not null references user_groups(id) on delete cascade,
    added_at timestamptz not null default now(),
    unique (topic_id, group_id)
);

create index if not exists idx_forum_topic_allowed_groups_topic_id
    on forum_topic_allowed_groups (topic_id);

create index if not exists idx_forum_topic_allowed_groups_group_id
    on forum_topic_allowed_groups (group_id);
```

### RLS Notes for User Groups & Private Topics

- **`user_groups`**: `SELECT`, `INSERT`, `UPDATE`, and `DELETE` restricted to `owner_id = auth.uid()` (plus read access where needed for resolving private topic membership).
- **`user_group_members`**: Owner of the parent `user_groups` row (`EXISTS (SELECT 1 FROM user_groups g WHERE g.id = group_id AND g.owner_id = auth.uid())`) can insert/delete members; members can read rows for their own `user_id = auth.uid()`.
- **`forum_topics` (private visibility check)**: A user can read/post in a private topic when `created_by = auth.uid()`, OR `auth.uid()` is in `forum_topic_invitations`, OR `EXISTS (SELECT 1 FROM forum_topic_allowed_groups tag JOIN user_group_members ugm ON ugm.group_id = tag.group_id WHERE tag.topic_id = forum_topics.id AND ugm.user_id = auth.uid())`.
