// إنشاء الصور: Cloudflare (إن وُجدت المفاتيح) وإلا Pollinations (بدون مفتاح)
export const config = { maxDuration: 60 };
const hits = new Map();
const LIMIT = 10, WINDOW = 60 * 60 * 1000; // 10 صور/ساعة لكل مستخدم

async function toEnglish(prompt) {
  if (!process.env.GROQ_API_KEY) return prompt;
  try {
    const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", Authorization: "Bearer " + process.env.GROQ_API_KEY },
      body: JSON.stringify({
        model: process.env.IMAGE_PROMPT_MODEL || "openai/gpt-oss-20b", max_tokens: 300, reasoning_effort: "low",
        messages: [
          { role: "system", content: "Translate the user's image request to English and rewrite it as one concise, vivid image-generation prompt. Output only the prompt, nothing else." },
          { role: "user", content: prompt }
        ]
      })
    });
    const d = await r.json();
    const t = d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content;
    return t && t.trim() ? t.trim().slice(0, 600) : prompt;
  } catch (e) { return prompt; }
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "method" });
  if (process.env.ACCESS_CODE && req.headers["x-access-code"] !== process.env.ACCESS_CODE)
    return res.status(401).json({ error: "رمز الدخول غير صحيح." });
  const ip = (req.headers["x-forwarded-for"] || "").split(",")[0] || "x";
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter(t => now - t < WINDOW);
  if (arr.length >= LIMIT) return res.status(429).json({ error: "وصلت للحد المسموح من الصور هذه الساعة، حاول لاحقًا." });
  arr.push(now); hits.set(ip, arr);

  const prompt = String((req.body && req.body.prompt) || "").trim().slice(0, 500);
  if (!prompt) return res.status(400).json({ error: "اكتب وصف الصورة." });
  const en = await toEnglish(prompt);

  try {
    const acc = process.env.CLOUDFLARE_ACCOUNT_ID, tok = process.env.CLOUDFLARE_API_TOKEN;
    if (acc && tok) {
      const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${acc}/ai/run/@cf/black-forest-labs/flux-1-schnell`, {
        method: "POST",
        headers: { Authorization: "Bearer " + tok, "content-type": "application/json" },
        body: JSON.stringify({ prompt: en, steps: 4 })
      });
      const d = await r.json();
      const b64 = d && d.result && d.result.image;
      if (r.ok && b64) return res.status(200).json({ image: "data:image/jpeg;base64," + b64 });
    }
    const seed = Math.floor(Math.random() * 1e6);
    const r2 = await fetch(`https://image.pollinations.ai/prompt/${encodeURIComponent(en)}?model=flux&nologo=true&width=768&height=768&seed=${seed}`);
    const type = r2.headers.get("content-type") || "";
    if (!r2.ok || !type.startsWith("image/")) return res.status(502).json({ error: "خدمة الصور مشغولة حاليًا، حاول بعد قليل." });
    const buf = Buffer.from(await r2.arrayBuffer());
    return res.status(200).json({ image: `data:${type};base64,${buf.toString("base64")}` });
  } catch (e) {
    return res.status(502).json({ error: "تعذر إنشاء الصورة الآن، حاول لاحقًا." });
  }
}
