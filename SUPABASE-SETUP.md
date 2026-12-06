# Canopy Arcade — backend setup

The website is hosted on GitHub Pages, which is static hosting. Real accounts and shared leaderboards need a database/auth service. This build uses Supabase (free tier is enough to start).

## 1. Create the backend
1. Open https://supabase.com and create a free project.
2. Choose a database password and region.
3. Wait for the project to finish provisioning.
4. Open **SQL Editor → New query**.
5. Copy all of `supabase/schema.sql` from this repository into the editor and run it.

## 2. Add the public project settings
1. In Supabase, open **Project Settings → API**.
2. Copy the **Project URL** and the **anon/public key** (not the service_role key).
3. Edit `arcade-config.js` in GitHub.
4. Replace `YOUR_SUPABASE_PROJECT_URL` and `YOUR_SUPABASE_ANON_KEY`.
5. Commit the change. GitHub Pages will deploy it.

## 3. Enable email accounts
In Supabase, open **Authentication → Providers → Email** and enable email/password sign-in. For testing, you can turn off email confirmation; before public launch, configure SMTP and keep confirmation enabled.

## What this first online release supports
- Real email/password sign-up and sign-in.
- Profiles and balances stored in Postgres.
- Shared leaderboard populated by real accounts.
- Daily bonus claim enforced by the database (once per UTC day).
- Server-side coin updates and cosmetic purchases.
- Guests can still try games locally.

## Important limits
- This is an MVP. The current mini-game results are sent from the browser, so a determined user could manipulate game outcomes. Do not treat coins as money or valuable property.
- Multiplayer rooms, chat, friend requests, moderation/admin tools, game catalog management, and anti-cheat validation are not implemented yet.
- Do not publish a Supabase service_role key. Only the anon/public key belongs in the browser.
