// Canopy AI — Cloudflare Worker + Workers AI.
// No Puter SDK, account session, or client-side secret is required.
const MODEL = "@cf/zai-org/glm-4.7-flash";
const DAILY_REQUEST_LIMIT_PER_IP = 20;
const WINDOW_MS = 60_000;
const windows = new Map();

function reply(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "https://canopy.root.sx",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Vary": "Origin"
    }
  });
}

function extractText(result) {
  if (typeof result === "string") return result;
  if (typeof result?.response === "string") return result.response;
  if (typeof result?.result?.response === "string") return result.result.response;
  if (typeof result?.choices?.[0]?.message?.content === "string") return result.choices[0].message.content;
  if (typeof result?.output_text === "string") return result.output_text;
  return "";
}

function parseJsonText(value) {
  const clean = String(value || "").replace(/```json/gi, "").replace(/```/g, "").trim();
  const first = Math.min(...["{", "["].map(mark => {
    const at = clean.indexOf(mark);
    return at < 0 ? Number.MAX_SAFE_INTEGER : at;
  }));
  const last = Math.max(clean.lastIndexOf("}"), clean.lastIndexOf("]"));
  if (first === Number.MAX_SAFE_INTEGER || last < first) throw new Error("The AI returned an unreadable response.");
  return JSON.parse(clean.slice(first, last + 1));
}

function allowedOrigin(request) {
  const origin = request.headers.get("Origin");
  return !origin || origin === "https://canopy.root.sx";
}

function rateLimited(request) {
  const ip = (request.headers.get("CF-Connecting-IP") || "unknown").slice(0, 80);
  const now = Date.now();
  const bucket = windows.get(ip);
  if (bucket && now - bucket.start < WINDOW_MS && bucket.count >= DAILY_REQUEST_LIMIT_PER_IP) return true;
  if (!bucket || now - bucket.start >= WINDOW_MS) windows.set(ip, { start: now, count: 1 });
  else bucket.count++;
  if (windows.size > 2000) {
    for (const [key, value] of windows) if (now - value.start >= WINDOW_MS) windows.delete(key);
  }
  return false;
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: {
        "Access-Control-Allow-Origin": "https://canopy.root.sx",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "86400"
      }});
    }
    if (!allowedOrigin(request)) return reply({ error: "Origin not allowed." }, 403);
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/health") {
      return reply({ ok: true, service: "canopy-ai-cloudflare", model: MODEL });
    }

    // Daily questions are served from the published daily.json file by the game.
    // This endpoint deliberately does not generate question banks or spend AI usage.
    if (request.method === "GET" && url.pathname === "/daily") {
      return reply({ error: "Daily questions are served from the GitHub Pages question file." }, 410);
    }

    if (request.method !== "POST" || (url.pathname !== "/" && url.pathname !== "")) {
      return reply({ error: "Not found." }, 404);
    }
    const length = Number(request.headers.get("Content-Length") || 0);
    if (length > 16_000) return reply({ error: "Request body is too large." }, 413);
    if (rateLimited(request)) return reply({ error: "Too many scoring requests. Wait a minute and try again." }, 429);

    let body;
    try { body = await request.json(); }
    catch { return reply({ error: "Request must contain valid JSON." }, 400); }
    if (!body || typeof body.prompt !== "string" || !body.prompt.trim()) {
      return reply({ error: "A prompt is required." }, 400);
    }
    if (body.prompt.length > 12_000) return reply({ error: "Prompt is too long." }, 413);
    if (!env.AI) return reply({ error: "Workers AI binding is missing. Add the AI binding named AI in Cloudflare." }, 503);

    try {
      const result = await env.AI.run(MODEL, {
        messages: [
          { role: "system", content: "Follow the user's requested output format exactly. Return valid JSON only, with no markdown or commentary." },
          { role: "user", content: body.prompt }
        ],
        max_tokens: 220,
        temperature: 0.1
      });
      const parsed = parseJsonText(extractText(result));
      return reply({ json: parsed });
    } catch (error) {
      const message = String(error?.message || error || "Workers AI request failed").slice(0, 220);
      return reply({ error: message }, 502);
    }
  }
};
