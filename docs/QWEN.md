# Crossword Assistant - Project Context

## Project Overview

This is a Next.js 15 application called "Crossword Assistant" that helps users find words for crossword puzzles. The application features:

1. **Word Search Functionality**: Users can search for words by pattern (with wildcard support) in both English and Slovenian
2. **Search Limit System**: Implements rate limiting for anonymous and authenticated users to prevent abuse
3. **Database Integration**: Uses Supabase as the backend database for storing words, meanings, and search tracking
4. **Authentication**: Supports user authentication with Supabase Auth
5. **Performance Optimizations**: Implements database functions and optimized queries for better performance
6. **Responsive UI**: Built with Tailwind CSS and React 19
7. **User Dashboard**: Provides authenticated users with a centralized area to manage their account and administrative features
8. **Dark Mode Support**: Offers both light and dark UI themes with system preference detection
9. **Dictionary Management**: Allows users to contribute to the dictionary with a submission and approval workflow

## Technology Stack

- **Framework**: Next.js 15 with React 19 and TypeScript
- **Styling**: Tailwind CSS
- **Backend**: Supabase (PostgreSQL database with Supabase Auth)
- **Testing**: Playwright for end-to-end testing
- **Deployment**: Ready for Vercel deployment

## Key Features

### Search Logic Improvements
- Enhanced multi-term search with AND logic across words and meanings
- Exact phrase search using quotes ("exact phrase")
- Better pattern matching for complex searches
- Improved search result ranking and filtering
- Search results pagination with configurable items per page
- Advanced search filters (word length, frequency range, exclude words)
- Wildcard search support (* for any characters, ? for single character)
- Multi-language support (English/Slovenian)
- Search by both word matches and meaning matches
- Results sorted by frequency (descending) and then alphabetically

### Search Limit System
- Anonymous users: 1000 searches per day (tracked by IP address)
- Authenticated users: 2000 searches per day (tracked by user ID)
- Special handling for localhost development (unlimited searches)
- Optimized database functions for performance

### UI Components
- Dark mode support with system preference detection
- Responsive design
- "Word of the day" feature
- Statistics panel showing database metrics
- Search history tracking

### User Dashboard
- Personal data management (password change)
- Dictionary management (add/approve/decline word submissions)
- User administration (for admin users)
- Role-based access control

### Header Component
- Displays user's username or email in the top navigation bar
- Shows "User" as fallback when neither username nor email is available
- Provides quick access to dashboard and logout functionality
- Responsive design with mobile menu support
- Dark mode toggle button

### Authentication & Authorization
- User registration and login
- Session management with Supabase Auth
- Middleware protection for dashboard routes
- Role-based access control (user/admin)
- Username collection during signup
- Username validation (minimum 3 characters)
- Username uniqueness check during registration

## Development Setup

### Prerequisites
- Node.js (version not specified but compatible with Next.js 15)
- npm, yarn, pnpm, or bun package manager

### Environment Variables
The application requires Supabase configuration:
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`

### Installation
```bash
npm install
```

### Running the Application
```bash
# Development mode
npm run dev

# Production build
npm run build
npm run start
```

### Testing
```bash
# Run all tests
npm test

# Run tests with specific browser
npx playwright test --project=chromium

# Run tests in UI mode
npm run test:ui

# View HTML test report
npx playwright show-report
```

### Other Scripts
```bash
# Lint the code
npm run lint

# Seed the database with initial data
npm run seed
```

## Project Structure

```
├── actions/                 # Server actions for database operations
├── app/                     # Next.js app directory with pages and components
│   ├── api/                 # Custom API endpoints for health checks and database operations
│   ├── auth/                # Authentication pages and actions
│   ├── components/          # Reusable UI components
│   ├── dashboard/           # User dashboard with personal data, dictionary, and user management
│   ├── landing/             # Landing page for unauthenticated users
│   ├── login/               # Login page
│   ├── signup/              # User registration page
│   └── ...                  # Various test and debug pages
├── lib/                     # Library files (Supabase client configuration)
├── migrations/              # Database migration scripts
├── public/                  # Static assets and data files
├── supabase/                # Supabase configuration and migration files
├── tests/                   # Playwright test files (not shown in directory)
├── utils/                   # Utility scripts (database seeding)
├── middleware.ts            # Next.js middleware for authentication
├── next.config.ts          # Next.js configuration
├── package.json            # Project dependencies and scripts
├── playwright.config.ts    # Playwright testing configuration
├── README.md               # Project documentation
├── tsconfig.json           # TypeScript configuration
```

## Database Schema

The application uses a Supabase PostgreSQL database with the following main tables:

### Words Table
```sql
CREATE TABLE public.words (
  ID SERIAL PRIMARY KEY,
  WORD TEXT NOT NULL,
  LENGTH_WORD INTEGER,
  FREQ_WORD INTEGER,
  language TEXT NOT NULL DEFAULT 'en',
  status public.submission_status NOT NULL DEFAULT 'approved',
  user_add UUID REFERENCES auth.users(id),
  time_add TIMESTAMPTZ DEFAULT now(),
  user_mod UUID REFERENCES auth.users(id),
  time_mod TIMESTAMPTZ
);
```

### Meanings Table
```sql
CREATE TABLE public.meanings (
  ID SERIAL PRIMARY KEY,
  ID_WORD INTEGER NOT NULL REFERENCES public.words(ID),
  MEANING TEXT NOT NULL,
  status public.submission_status NOT NULL DEFAULT 'approved',
  user_add UUID REFERENCES auth.users(id),
  time_add TIMESTAMPTZ DEFAULT now(),
  user_mod UUID REFERENCES auth.users(id),
  time_mod TIMESTAMPTZ
);
```

### User Search Limits Table
```sql
CREATE TABLE IF NOT EXISTS user_search_limits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id), -- NULL for anonymous users
  session_id TEXT, -- For tracking anonymous users
  ip_address INET, -- For tracking anonymous users by IP
  search_count INTEGER DEFAULT 0,
  last_reset TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
```

### Profiles Table
```sql
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username TEXT UNIQUE,
  CONSTRAINT username_length CHECK (char_length(username) >= 3)
);
```

The profiles table has been enhanced to:
- Store usernames for display purposes
- Enforce username uniqueness
- Require a minimum username length of 3 characters
- Link to auth.users table with cascade delete

### Enum Types
```sql
CREATE TYPE public.submission_status AS ENUM ('pending', 'approved', 'declined');
```

### Indexes
- `idx_words_language` on `words(language)` for better search performance
- `idx_user_search_limits_user_id` on `user_search_limits(user_id)` for efficient lookups
- `idx_user_search_limits_session_id` on `user_search_limits(session_id)` for efficient lookups
- `idx_user_search_limits_last_reset` on `user_search_limits(last_reset)` for efficient lookups
- `idx_user_search_limits_unique_user_id` on `user_search_limits(user_id)` (unique, allows NULLs)
- `idx_user_search_limits_unique_ip_address` on `user_search_limits(ip_address)` (unique, allows NULLs)

### Relationships
- `meanings.ID_WORD` references `words.ID` to establish the relationship between words and their meanings
- `user_search_limits.user_id` references `auth.users(id)` to link search limits to authenticated users

## Search Functionality

The application provides robust word search functionality through the `searchWordsByLanguage` server action. The search works as follows:

### Search Process
1. **Input Parameters**: The search function accepts a search term, language code ('en' or 'sl'), and a boolean flag for wildcard usage
2. **Dual Search Approach**: The search looks for matches in both:
   - Word entries (in the `words` table)
   - Meaning entries (in the `meanings` table)
3. **Query Execution**: Two separate queries are run:
   - One to find words matching the search term
   - Another to find meanings matching the search term
4. **Result Combination**: The results from both queries are combined:
   - Word IDs from direct word matches are collected
   - Word IDs from meaning matches are collected
   - The word ID lists are merged and deduplicated
5. **Data Retrieval**: Full word and meaning data is retrieved for all matching word IDs
6. **Result Formatting**: Words are combined with their associated meanings
7. **Sorting**: Results are sorted by word frequency (descending) and then alphabetically

### Wildcard Support
When wildcard mode is enabled:
- `*` matches any sequence of characters (converted to `%` in SQL LIKE queries)
- `?` matches any single character (converted to `_` in SQL LIKE queries)
- The search term is converted to a case-insensitive pattern

### Language Filtering
Searches are filtered by the specified language, ensuring that users only see results in their selected language (English or Slovenian).

### Status Filtering
Only words and meanings with 'approved' status are returned in search results, ensuring quality control.

### Performance Considerations
- The search uses ILIKE queries for case-insensitive pattern matching
- Results are sorted in memory after retrieval
- Word frequency is used to rank results, showing more common words first

## Performance Optimizations

1. **Database Functions**: Uses PostgreSQL functions (`get_user_search_status`, `increment_user_search_count`, etc.) for atomic operations
2. **Batch Updates**: Updates word frequencies in batches rather than individually
3. **Reduced Round Trips**: Optimized queries to minimize database round trips
4. **Efficient Indexing**: Proper indexes for fast lookups

## Development Conventions

1. **Server Actions**: Business logic is implemented as server actions in the `actions/` directory
2. **Type Safety**: Strong typing with TypeScript interfaces
3. **Component Structure**: React components organized in the `app/components/` directory
4. **Styling**: Tailwind CSS with dark mode support
5. **Error Handling**: Comprehensive error handling in server actions

## Key Files

1. `app/page.tsx`: Main application page with search functionality
2. `actions/languageSearchActions.ts`: Language-aware word search with pagination support
3. `actions/searchLimitActions.ts`: Search limit tracking and enforcement
4. `middleware.ts`: Authentication and route protection
5. `lib/supabase/server.ts`: Supabase client configuration
6. `app/dashboard/layout.tsx`: Dashboard layout with navigation
7. `app/dashboard/personal-data/page.tsx`: Personal data management
8. `app/dashboard/manage-dictionary/page.tsx`: Dictionary submission management
9. `app/dashboard/users/page.tsx`: User administration (admin only)
10. `app/auth/actions.ts`: Authentication actions including signup with username support
11. `app/signup/page.tsx`: User registration page with username field
12. `app/components/Header.tsx`: Main application header with username display

## Dashboard Functionality

The dashboard provides authenticated users with a centralized area to manage their account settings and administrative features. It includes several sections accessible through a sidebar navigation:

### Dashboard Structure
- **Layout**: Responsive sidebar navigation with mobile support
- **Access Control**: Middleware protection for all dashboard routes
- **Role-based Access**: Certain sections only accessible to admin users

### Sections

#### 1. Personal Data (`/dashboard/personal-data`)
Allows users to manage their account information:
- Displays account email and creation date
- Provides a form to change password with validation
- Requires current password verification for security
- Enforces password complexity requirements (minimum 6 characters)
- Shows success/error feedback messages

#### 2. Manage Dictionary (`/dashboard/manage-dictionary`)
Enables users to contribute to the dictionary and administrators to moderate submissions:
- View pending word/meaning submissions
- Add new word/meaning submissions
- Edit existing submissions
- Approve or decline submissions (admin only)
- Shows submission type, content, language, meaning, and submitter information
- Displays username instead of email for submitter identification when available

#### 3. Users (`/dashboard/users`) - Admin Only
Provides administrative capabilities for managing users:
- View all users with their email, username, and role
- Edit user roles (user/admin)
- Delete users (with confirmation modal)
- Prevents users from deleting themselves
- Role-based access control (only accessible to admin users)

### Security Considerations
- All dashboard routes are protected by middleware
- Unauthenticated users are redirected to the login page
- Password changes require current password verification
- User deletion requires confirmation
- Admin-only sections are protected by role checks
- Server actions use secure Supabase authentication

## Dictionary Management

The application includes a comprehensive dictionary management system that allows both regular users and administrators to contribute to and manage the word database:

### Submission Workflow
1. **User Submissions**: Regular users can submit new words or meanings which are initially marked as 'pending'
2. **Administrator Review**: Admin users can review pending submissions in the dashboard
3. **Approval Process**: Admins can approve or decline submissions
4. **Status Tracking**: Each word and meaning has a status (pending, approved, declined)
5. **User Attribution**: Submissions are tracked to the user who submitted them

### Contribution Features
- Users can add new words with meanings
- Users can add additional meanings to existing words
- Admin users can directly add approved content
- Regular users can edit their own pending submissions
- Admins can edit any content regardless of status

### Data Validation
- Words are validated for length and content
- Meanings are validated for content
- Language is tracked for each word
- Duplicate prevention mechanisms

## API Endpoints

The application includes several API endpoints for monitoring and maintenance:

### Health Check (`/api/health-check`)
Verifies that all database functions are working correctly:
- Tests table access to `user_search_limits`
- Tests all search limit functions (increment, get status for users and IPs)
- Returns detailed status information for each component

### Database Management
Various API endpoints for database setup, testing, and maintenance:
- Table structure verification
- Constraint checking
- Performance testing
- Search table initialization
- Search count reset functionality

## Key Files

1. `app/page.tsx`: Main application page with search functionality
2. `actions/wordActions.ts`: Word-related database operations
3. `actions/searchLimitActions.ts`: Search limit tracking and enforcement
4. `actions/dictionaryActions.ts`: Dictionary management functionality
5. `actions/languageSearchActions.ts`: Language-aware word search with pagination support
6. `middleware.ts`: Authentication and route protection
7. `lib/supabase/server.ts`: Supabase client configuration
8. `app/dashboard/layout.tsx`: Dashboard layout with navigation
9. `app/dashboard/personal-data/page.tsx`: Personal data management
10. `app/dashboard/manage-dictionary/page.tsx`: Dictionary submission management
11. `app/dashboard/users/page.tsx`: User administration (admin only)
12. `app/components/Header.tsx`: Main application header with auth controls
13. `app/components/PaginationControls.tsx`: Pagination controls for search results
14. `app/api/health-check/route.ts`: Health check API endpoint

## New Features Implemented

### Search Results Pagination
- Added pagination functionality to search results with configurable results per page (10, 20, 50, 100)
- Implemented Previous/Next navigation and page number links
- Added results count display showing current range and total results
- Integrated pagination controls below search results table
- Added localStorage functionality to remember user's preferred items per page setting
- Updated server action to support pagination parameters and return metadata

### Loading States Implementation
- Added skeleton screens for search results to improve perceived performance
- Implemented progress indicators for long-running operations
- Added specific loading text for different operations ("Checking search limits...", "Searching for words...", etc.)
- Implemented error states with proper error display
- Added loading overlay that appears only during search operations and not during other background tasks
- Fixed loading behavior to clear old results immediately on new search and show skeleton until new results are complete
- Optimized loading behavior to only increment search count for new searches, not for pagination of existing results

## Testing

The project includes Playwright for end-to-end testing with support for Chromium, Firefox, and Webkit browsers. Tests are configured to run against a local development server.

## Deployment

The application is ready for deployment on Vercel, with environment variables needed for Supabase configuration.

## Mobile Responsiveness Features

### Implementation Details
- **Enhanced Touch Targets**: All buttons, inputs, and interactive elements now have minimum 48px touch targets for better mobile usability
- **Mobile Navigation**: Implemented collapsible sidebar with hamburger menu for dashboard navigation on mobile devices
- **Swipe Gestures**: Added swipe functionality to navigate between search result pages (swipe left for next page, swipe right for previous)
- **Responsive Layout**: Improved layout for mobile screens with vertical stacking of elements and optimized spacing
- **Mobile-First Design**: Applied responsive design principles using Tailwind CSS breakpoints (sm, md, lg, xl)
- **Improved Dashboard Layout**: Added mobile-friendly menu toggle button and optimized sidebar behavior

### Additional Enhancements
1. **Layout Adjustments**: 
   - Made search results section wider by adjusting main content to 4/5 (80%) on lg screens and 5/6 (83.3%) on xl screens
   - Adjusted Word Statistics panel width to 1/5 (20%) on lg screens and 1/6 (16.7%) on xl screens
   - Added proper spacing between sidebar and content in dashboard (lg:pl-6)
2. **Reduced Page Margins**: 
   - In AppLayout: Changed from p-2 pb-5 gap-4 sm:p-5 to p-1 pb-3 gap-2 sm:p-3
   - In main page: Adjusted horizontal margins from mx-2 sm:mx-4 to mx-0 sm:mx-1 with lg:mx-auto centering
3. **Improved Form Layout**: 
   - Changed search form from horizontal to vertical stacking on mobile
   - Added appropriate spacing and sizing for mobile touch targets
4. **Swipe Navigation**: 
   - Added swipe left/right gesture support for pagination on search results
   - Implemented SwipeGestures component to navigate between pages

## Advanced Search and Wildcard Search Features

### Advanced Search Filters
- **Word Length Filter**: A specific number field that allows users to search for words of exact length (0 for any length)
  - When wildcards are enabled, this field is automatically set to 0 and disabled
  - The field is labeled "Specific Length (0 for any length)" with appropriate instructions
- **Frequency Range Filter**: Allows users to specify minimum and maximum frequency values for results
- **Exclude Words Filter**: Enables users to exclude specific terms from search results
  - Users can enter multiple terms separated by commas
  - Both words and their meanings are checked against the exclude terms
  - The filter text is "Words/terms to exclude from results (e.g., english poet). Separate multiple terms with commas."

### Wildcard Search Behavior
- **Special Characters**: 
  - `*` matches any sequence of characters (converted to `%` in SQL LIKE queries)
  - `?` matches any single character (converted to `_` in SQL LIKE queries)
- **Meaning Table Exclusion**: When wildcard search is enabled, searches only occur in the words table, not in the meanings table
- **Length Calculation from Pattern**: 
  - When the search term contains only `?` characters (without `*`), the system calculates the expected word length from the pattern
  - For example, searching for "p??t" will return only 4-letter words matching that pattern
  - This behavior takes precedence over the Word Length filter in Advanced Filters
  - The Word Length filter is set to 0 and disabled when wildcards are active

### Implementation Details
- **Component Integration**: The AdvancedSearchFilters component receives the wildcard state as a prop to properly disable the Word Length field
- **Database Query Optimization**: When wildcards are active and contain only `?` characters, the effective word length is determined from the search pattern
- **Pattern Length Calculation**: For patterns with only `?` characters (e.g. "p??t"), the length is calculated as `searchTerm.length`
- **Filter Priority**: Wildcard pattern length takes precedence over the Word Length filter when wildcards are enabled

## Profile Picture and Bio Implementation

### New Fields Added
- Added `avatar_url` field to profiles table to store profile picture URLs
- Added `bio` field to profiles table to store user biographies
- Created migration file `supabase/migrations/20250929000003_add_avatar_bio_to_profiles.sql` for these changes

### Frontend Implementation
- Updated ProfileData interface to include new fields
- Added avatar upload functionality with Supabase Storage integration
- Implemented bio text area with character counter
- Added validation for avatar uploads (file type and size)
- Enhanced Account Information display to show avatar and bio
- Updated profile update function to handle new fields
- Added proper error handling and user feedback

### Key Features
- Users can upload profile pictures that are stored in Supabase Storage
- Automatic handling of file naming with UUIDs to prevent conflicts
- File validation (image types only, max 5MB)
- Ability to remove existing avatars
- Character counter for bio (max 200 characters)
- Proper fallbacks when no avatar is set
- Responsive design for all new components