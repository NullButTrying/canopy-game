// Canopy shared AI worker.
// AI usage and the daily counter belong to the Puter account that owns this worker.
const windows = new Map();
const DAILY_AI_LIMIT = 100;
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});

router.get("/health", async () => ({ ok: true, service: "canopy-ai", dailyLimit: DAILY_AI_LIMIT }));

router.post("/", async ({ request }) => {
  const origin = request.headers.get("origin");
  if (origin && origin !== "https://canopy.root.sx") {
    return json({ error: "Origin not allowed." }, 403);
  }
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > 16_000) return json({ error: "Request body is too large." }, 413);

  // Best-effort per-IP burst guard. The account-wide daily cap below is persistent.
  const ip = (request.headers.get("x-forwarded-for") || "unknown").split(",")[0].trim();
  const now = Date.now();
  const bucket = windows.get(ip);
  if (bucket && now - bucket.start < 60_000 && bucket.count >= 30) {
    return json({ error: "Too many requests. Please wait a minute and try again." }, 429);
  }
  if (!bucket || now - bucket.start >= 60_000) windows.set(ip, { start: now, count: 1 });
  else bucket.count++;

  let body;
  try { body = await request.json(); }
  catch { return json({ error: "Request must contain valid JSON." }, 400); }
  if (!body || typeof body.prompt !== "string" || !body.prompt.trim()) {
    return json({ error: "A prompt is required." }, 400);
  }
  if (body.prompt.length > 12_000) return json({ error: "Prompt is too long." }, 413);

  // Atomic Puter KV counter: all players and browser tabs share this UTC-day limit.
  // Count attempts before calling AI so concurrent requests cannot overspend the cap.
  const day = new Date().toISOString().slice(0, 10);
  const usageKey = "canopy:ai:daily:" + day;
  let used;
  try {
    used = await me.puter.kv.incr(usageKey);
    if (used === 1) {
      try { await me.puter.kv.expire(usageKey, 172800); } catch (_) {}
    }
  } catch (error) {
    return json({ error: "The daily AI usage limit could not be checked. AI is paused for safety." }, 503);
  }
  if (used > DAILY_AI_LIMIT) {
    return json({ error: "Canopy has reached its daily AI limit of " + DAILY_AI_LIMIT + " requests. Try again after midnight UTC." }, 429);
  }

  try {
    // 'me' is the worker owner's Puter identity; players do not need to sign in.
    const response = await me.puter.ai.chat(
      body.prompt + "\n\nReply with ONLY valid JSON, no markdown."
    );
    let content = typeof response === "string" ? response : response?.message?.content;
    if (Array.isArray(content)) content = content.map(part => part?.text || "").join("");
    if (!content && response?.text) content = response.text;
    content = String(content || "").replace(/\`\`\`json|\`\`\`/g, "").trim();
    const first = Math.min(...["[", "{"].map(mark => content.indexOf(mark) < 0 ? 1e9 : content.indexOf(mark)));
    const last = Math.max(content.lastIndexOf("]"), content.lastIndexOf("}"));
    if (first === 1e9 || last < first) throw new Error("Puter returned an unreadable AI response.");
    const parsed = JSON.parse(content.slice(first, last + 1));
    return json({ json: parsed, remainingToday: Math.max(0, DAILY_AI_LIMIT - used) });
  } catch (error) {
    return json({ error: String(error?.message || error || "AI request failed").slice(0, 240) }, 502);
  }
});
