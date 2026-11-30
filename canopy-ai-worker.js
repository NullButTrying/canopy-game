// Canopy shared AI worker.
// Calls are billed to the Puter account that owns this worker via me.puter.ai.
const windows = new Map();
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});

router.get("/health", async () => ({ ok: true, service: "canopy-ai" }));

router.post("/", async ({ request }) => {
  const origin = request.headers.get("origin");
  if (origin && origin !== "https://canopy.root.sx") {
    return json({ error: "Origin not allowed." }, 403);
  }
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > 16_000) return json({ error: "Request body is too large." }, 413);
  // Basic guardrails for a public endpoint. This is a best-effort per-edge rate limit,
  // not a substitute for a stronger abuse-control layer if the game becomes popular.
  const ip = (request.headers.get("x-forwarded-for") || "unknown").split(",")[0].trim();
  const now = Date.now();
  const bucket = windows.get(ip);
  if (bucket && now - bucket.start < 60_000 && bucket.count >= 30) {
    return json({ error: "Too many requests. Please wait a minute and try again." }, 429);
  }
  if (!bucket || now - bucket.start >= 60_000) windows.set(ip, { start: now, count: 1 });
  else bucket.count++;

  try {
    const body = await request.json();
    if (!body || typeof body.prompt !== "string" || !body.prompt.trim()) {
      return json({ error: "A prompt is required." }, 400);
    }
    if (body.prompt.length > 12_000) return json({ error: "Prompt is too long." }, 413);

    // 'me' is the worker owner's Puter identity. Do not replace this with user.puter:
    // that would charge each player instead of the owner.
    const response = await me.puter.ai.chat(
      body.prompt + "\n\nReply with ONLY valid JSON, no markdown."
    );
    let content = typeof response === "string"
      ? response
      : response?.message?.content;
    if (Array.isArray(content)) content = content.map(part => part?.text || "").join("");
    if (!content && response?.text) content = response.text;
    content = String(content || "").replace(/```json|\`\`\`/g, "").trim();

    const first = Math.min(
      ...["[", "{"].map(mark => content.indexOf(mark) < 0 ? 1e9 : content.indexOf(mark))
    );
    const last = Math.max(content.lastIndexOf("]"), content.lastIndexOf("}"));
    if (first === 1e9 || last < first) throw new Error("Puter returned an unreadable AI response.");
    const parsed = JSON.parse(content.slice(first, last + 1));
    return json({ json: parsed });
  } catch (error) {
    return json({ error: String(error?.message || error || "AI request failed").slice(0, 240) }, 502);
  }
});
