# My Wall

My Wall is a public pinboard inspired by the early web. Anyone can share a note or photo without an account. The latest 50 posts appear newest first, and Supabase Realtime inserts update open tabs.

[Open My Wall on Vercel](https://my-wall-ruby.vercel.app/)

## Run locally

1. Install Node.js 22 or later and run `npm ci`.
2. Create a Supabase project with the Data API enabled and apply the migration in [supabase/migrations](supabase/migrations). For example, with an authenticated Supabase CLI, run `npx supabase db push --remote=<project-ref>` (CLI 3.x).
3. Copy `.env.example` to `.env.local`. Set the Supabase URL, publishable key and server-only secret key from the project dashboard. Generate a separate rate-limiter secret with `openssl rand -hex 32`.
4. Run `npm run dev` and visit `http://localhost:3000`. Use `npm run typecheck` and `npm run build` to check a build.

## Deploy

Import the repository into Vercel and set the four environment variables for Production before deploying. Mark `SUPABASE_SECRET_KEY` and `WALL_RATE_LIMIT_SECRET` as sensitive. Keep both out of Git and browser code.

## How posting works

- Next.js renders the first 50 posts, newest first, on the server. The browser uses Supabase Postgres Changes to receive inserts and refreshes the feed after reconnecting.
- The public Supabase role can read posts. Only the server route can create them. It validates the 280-character limit, rejects cross-origin browser submissions, and uses a database-backed rate limiter with per-client and site-wide limits. The database stores a keyed hash for rate limiting and does not store raw IP addresses.
- Photos must be still JPEG, PNG, or WebP files at most 2 MB. The route checks the decoded format and pixel count, then re-encodes the photo as a metadata-free WebP. The Storage bucket accepts only WebP up to 600 KiB and has no anonymous write policy. There are separate photo rate and capacity limits.
- The migration seeds two opening notes from the Wall keeper. Visitors post under the default name “A neighbor.”

The pinboard illustration is original SVG artwork. Design review used [Unslop by Damir Sokolovsky](https://github.com/heydamir/unslop).
