// Canopy shared AI worker.
// AI usage and the daily counter belong to the Puter account that owns this worker.
const windows = new Map();
const DAILY_AI_LIMIT = 100;
const DAILY_GENERATION_LIMIT = 1;
const AI_MODEL = "gpt-5.4-nano";
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "https://canopy.root.sx" }
});

router.get("/health", async () => ({ ok: true, service: "canopy-ai", dailyLimit: DAILY_AI_LIMIT }));


// Daily prompts live in the worker owner's private KV store, not in the public page source.
router.get("/daily", async ({ request }) => {
  const origin = request.headers.get("origin");
  if (origin && origin !== "https://canopy.root.sx") return json({ error: "Origin not allowed." }, 403);
  const day = new Date().toISOString().slice(0, 10);
  const key = "canopy:daily:questions:" + day;
  const valid = value => Array.isArray(value) && value.length === 7 &&
    value.every(item => item && typeof item.q === "string" && Array.isArray(item.o) && item.o.length >= 40 &&
      item.o.every(answer => answer && typeof answer.name === "string" && Array.isArray(answer.keys) && typeof answer.g === "number"));
  try {
    const saved = await me.puter.kv.get(key);
    if (valid(saved)) return json({ qs: saved, day });
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const previous = await me.puter.kv.get("canopy:daily:questions:" + yesterday);
    const seen = valid(previous) ? previous.map(item => item.q).join("; ") : "none";
    const prompt = `You write prompts for Canopy, a rarity trivia game. Write exactly 7 different open-ended prompts (3-9 words each) naming broad categories with many valid answers. Use specific pop culture, TV and film casts, fictional characters, musicians, historical figures, political candidates and campaigns, famous events, books, games, science and geography. Prefer prompts like Name an actor from The Office, Name a character from Stranger Things, Name someone who campaigned to lead a country, or Name a fictional detective. Never ask generic prompts about fruit, food, animals, colours, car brands, jobs, sports or household objects. Avoid current events, exact facts, and these recent prompts: ${seen}. For each prompt list at least 60 valid, DISTINCT example answers (1-3 words) spanning main cast, recurring cast, guest performers and genuinely obscure but verifiable names. Never pad the list with guesses or people who do not fit. Give each answer a rarity r from 1 to 100. Rarity must be calibrated: headline stars and principal cast are usually 1-20, regular supporting cast 15-45, recurring/guest cast 30-70, and genuinely minor one-off performers 65-95. Never give a household-name lead such as Steve Carell a score above 20. A score of 95+ must be reserved for an exceptionally obscure but unquestionably valid answer. Include exactly one answer with r=100, at least two more above 85, and two below 10. Include alternate spellings or plurals in "a" when useful. Reply ONLY with JSON shaped like [{\"q\":\"Name a bird\",\"o\":[{\"n\":\"robin\",\"r\":4,\"a\":[\"robins\"]}]}].`;
    const generationUsed = await me.puter.kv.incr("canopy:ai:daily-generation:" + day);
    if (generationUsed > DAILY_GENERATION_LIMIT) return json({ error: "Daily question generation has already been attempted. Use the published or saved questions." }, 429);
    const response = await me.puter.ai.chat(prompt + "\n\nReply with ONLY valid JSON, no markdown.", { model: AI_MODEL });
    let content = typeof response === "string" ? response : response?.message?.content;
    if (Array.isArray(content)) content = content.map(part => part?.text || "").join("");
    if (!content && response?.text) content = response.text;
    content = String(content || "").replace(/```json|```/g, "").trim();
    const first = Math.min(...["[", "{"].map(mark => content.indexOf(mark) < 0 ? 1e9 : content.indexOf(mark)));
    const last = Math.max(content.lastIndexOf("]"), content.lastIndexOf("}"));
    if (first === 1e9 || last < first) throw new Error("Puter returned an unreadable daily prompt set.");
    const raw = JSON.parse(content.slice(first, last + 1));
    if (!Array.isArray(raw) || raw.length < 7) throw new Error("Puter returned an invalid daily prompt set.");
    const parsed = raw.slice(0, 7).map(item => ({
      q: String(item.q || "").slice(0, 90),
      o: (Array.isArray(item.o) ? item.o : []).filter(answer => answer && typeof answer.n === "string").map(answer => {
        const name = answer.n.slice(0, 40);
        const norm = value => String(value).toLowerCase().replace(/^(a|an|the)\\s+/, "").replace(/[^a-z0-9]/g, "").replace(/s$/, "");
        return { name, keys: [name, ...(Array.isArray(answer.a) ? answer.a : [])].map(norm).filter(Boolean),
          g: Math.max(1, Math.min(99, Math.round(+answer.r) || 1)) };
      })
    }));
    if (!parsed.every(item => item.q && item.o.length >= 40 && new Set(item.o.map(answer => answer.keys[0])).size >= 35)) throw new Error("Puter returned an invalid daily prompt set.");
    parsed.forEach(item => {
      const rarest = item.o.reduce((best, answer) => answer.g > best.g ? answer : best);
      rarest.g = 100;
      rarest.top = 1;
    });
    const expiry = Math.floor(Date.now() / 1000) + 172800;
    await me.puter.kv.set(key, parsed, expiry, { onlyIfAbsent: true });
    const finalSet = await me.puter.kv.get(key);
    return json({ qs: valid(finalSet) ? finalSet : parsed, day });
  } catch (error) {
    return json({ error: String(error?.message || error || "Daily climb failed").slice(0, 240) }, 502);
  }
});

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
  const usageKey = "canopy:ai:scoring:" + day;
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
      body.prompt + "\n\nReply with ONLY valid JSON, no markdown.",
      { model: AI_MODEL }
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
