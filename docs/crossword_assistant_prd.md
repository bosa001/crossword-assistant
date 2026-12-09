# Crossword Assistant V1 (MVP) - PRD

## 1. Overview
**Crossword Assistant** is an online application designed to help users solve crosswords quickly. V1 (MVP) focuses on **fast search** of words by **pattern** and by **meaning keywords**.

## 2. Goals & Non-Goals
### ✅ Goals (V1)
- Provide fast and accurate search of words by pattern, keyword/meaning, or combined.
- Deliver results instantly via a simple web interface.
- Remote database hosted on Supabase.
- Import initial dataset (word list + meanings).

### ❌ Non-Goals (V1)
- User authentication.
- User submissions or voting.
- Pricing/subscriptions.
- Crossword-specific datasets.

## 3. Target Users
- Casual crossword solvers.
- Enthusiasts wanting a quick word finder.
- Early adopters for core functionality testing.

## 4. User Stories
1. Search by pattern.
2. Search by clue keywords.
3. Combine pattern + keywords.
4. Find words that are similar to my search term, even if misspelled.
5. Fast-loading results.

## 5. Features & Requirements
### 5.1 Core Features
- **Pattern Search**
- **Keyword/Meaning Search**
- **Fuzzy Search**
- **Combined Search**
- **Results Display** (word + meanings, optional sort by relevance/frequency)

### 5.2 Functional Requirements
- **Frontend**:
  - Web form with inputs for pattern and keywords; results list.
  - The UI must accept a simplified pattern format (e.g., using `?` for a single unknown character) and translate it into the necessary SQL regex format (e.g., `?A?E` becomes `^.A.E.# Crossword Assistant V1 (MVP) - PRD) before sending the query.
- **Backend / Database**: The database schema will be managed via Supabase CLI migrations. The CLI will be used to connect directly to the remote Supabase instance, without requiring a local Docker setup. The initial schema, including `pg_trgm` and Full-Text Search, will be applied from a migration file. An import script will be used for the initial dataset.

### 5.3 Non-Functional Requirements
- **Performance**: Search queries <500ms.
- **Scalability**: Support at least 10k words.
- **Availability**: 99% uptime.
- **Accessibility**: Mobile-friendly design.

### 5.4 Error Handling & Edge Cases
- **No Results Found:** If a search is valid but returns no results, the UI will display a clear, user-friendly message (e.g., "No words found matching your criteria.").
- **Invalid Input:** The UI will provide immediate feedback for invalid search patterns or empty inputs, disabling the search action where appropriate.
- **Backend/Server Error:** If an API call fails due to network or server issues, a generic error message will be displayed, asking the user to try again.

## 6. Tech Stack
- **Frontend:** Next.js (React, TailwindCSS, shadcn/ui), hosted on Vercel.
- **Backend:** Supabase (PostgreSQL + FTS + pg_trgm + Edge Functions if needed).
- **Database:** Supabase (Postgres schema with `words` + `meanings`).
- **Dev Tools:** VS Code + Gemini CLI + ChatGPT.

## 7. Milestones
1. Setup project environment.
2. Build search backend (pattern + keyword + combined).
3. Frontend integration.
4. Data import.
5. Testing, Deployment & Launch:
   - Unit test critical frontend logic (e.g., pattern translation).
   - Perform integration tests for the frontend-to-database connection.
   - Benchmark query performance to ensure it meets the <500ms goal.
   - Conduct manual end-to-end testing of the complete user workflow.

## 8. Success Criteria
- Correct pattern, keyword, and combined search results.
- Average search latency <500ms.
- Stable deployment.

## 9. Security Considerations
- **SQL Injection Prevention:** All database queries will be executed using the Supabase client library, which uses parameterized queries by default. This is the primary defense against SQL injection, as user input is never directly concatenated into SQL statements.
- **Input Validation & Sanitization:** The frontend will perform strict input validation before sending any data to the backend:
  - **Pattern Input:** Will be validated to only allow alphanumeric characters and the `?` wildcard. Input length will be limited to prevent overly complex or malicious regex patterns.
  - **Keyword Input:** Will be trimmed and have its length limited to prevent abuse.

