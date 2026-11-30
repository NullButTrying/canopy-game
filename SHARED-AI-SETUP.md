# Canopy shared Puter AI

Players use the Canopy AI endpoint without signing in to Puter. The worker calls `me.puter.ai.chat()`, so AI requests are billed to the Puter account that owns the worker.

## Deploy the worker

1. Merge this change into the branch/site that publishes `canopy.root.sx`.
2. Visit `https://canopy.root.sx/deploy-worker.html`.
3. Click **Sign in and deploy Canopy AI** and sign in to the Puter account that should own AI usage.
4. The page deploys or updates the worker named `canopy-ai` at `https://canopy-ai.puter.work`.
5. The deploy page checks the worker's `/health` endpoint. If it reports success, the worker is live and the game frontend is configured to call it.

The worker name is intentionally stable. To update its code later, update the source file in Puter and redeploy the existing worker rather than creating a second worker.

## Usage limits and safety

- A persistent, account-wide cap allows **100 AI requests per UTC day**. It counts calls across all players and tabs and resets at midnight UTC. Requests over the cap are rejected before reaching Puter AI.
- A separate best-effort limit allows at most 30 requests per minute per IP. People sharing a public IP may share this burst limit.
- The endpoint is public so the game can call it. These limits reduce accidental overuse but are not a complete defence against a determined attacker. Monitor Puter usage and disable the worker if unexpected activity appears.
- AI usage is billed to the worker owner's Puter account. No Puter token is placed in the repository or public HTML.
- The full-screen result overlay now stays visible until the player taps it or presses Enter/Space. In Settings, **Always** shows every result; **New finds** only shows unlisted positive answers; **Off** disables the overlay.
