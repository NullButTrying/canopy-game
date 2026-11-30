# Canopy shared Puter AI

This change prepares a shared Puter Serverless Worker so players do not need individual Puter sign-ins. The worker calls `me.puter.ai.chat()`, which uses the worker owner's Puter resources; do not change it to `user.puter`.

## Deploy the worker

1. Merge this change into the branch/site that publishes `canopy.root.sx`.
2. Visit `https://canopy.root.sx/deploy-worker.html`.
3. Click **Sign in and deploy Canopy AI** and sign in to the Puter account that should own AI usage.
4. The page deploys the worker named `canopy-ai`. Its URL should be `https://canopy-ai.puter.work`.
5. The deploy page waits briefly and checks the worker `/health` endpoint. If it reports success, the worker is live. Then connect the game frontend to the worker URL.

The worker name is intentionally stable. If updating its code later, update the source file in Puter and redeploy the existing worker rather than creating a second worker name.

## Safety and usage

- The Puter auth session stays in the owner's browser; no auth token is placed in this repository or public HTML.
- The worker uses `me.puter.ai`, so AI usage is attributed to the worker owner. Players do not authenticate with Puter.
- The endpoint is public so the game can call it. It applies basic request-size and best-effort per-IP rate limits, but those are not strong protection against a determined attacker. Monitor Puter usage and disable/delete the worker if unexpected usage appears.
- This is a draft integration until deployed and tested. Do not publish the frontend change to use the endpoint until the worker responds successfully.
