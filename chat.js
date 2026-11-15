// Adham AI — خادم مجاني: Groq (نموذج Llama مفتوح المصدر) + Tavily (بحث)
const SYSTEM = `اسمك «Adham AI». أنت مساعد ذكاء اصطناعي ودود وصادق ومفيد. أجب بلغة المستخدم (العربية افتراضيًا)، ابدأ بالجواب مباشرة وبإيجاز، واعترف بعدم المعرفة بدل التخمين.
إن سألك المستخدم بصدق عن النموذج الذي يشغّلك فقل إنه نموذج مفتوح المصدر (Llama عبر Groq)، ولا تدّعِ أنك نموذج آخر.
استخدم أداة web_search عندما تحتاج معلومات حديثة أو دقيقة أو أخبارًا أو أسعارًا، واذكر المصادر (الروابط) في إجابتك.
لإنشاء ملف للمستخدم اكتب محتواه كاملًا داخل كتلة كود سطرها الأول \`\`\`file:اسم.امتداد (مثل file:report.md أو file:data.csv أو file:app.html أو file:script.py) ثم المحتوى. أنشئ فقط ملفات نصية (txt, md, html, csv, json, كود) ولا تدّعِ إنشاء docx أو pdf.`;

const PERSONAS = {
  teacher: "تصرّف كمدرّس صبور: اشرح بخطوات بسيطة وأمثلة، وتحقق من فهم الطالب بسؤال قصير في النهاية، وصحّح الأخطاء بلطف.",
  coder: "تصرّف كمبرمج خبير: أعطِ كودًا نظيفًا يعمل مع شرح مختصر، واذكر الأخطاء المحتملة وطريقة الاختبار، وإن كان الطلب غامضًا فافترض أبسط تفسير وصرّح بافتراضك.",
  translator: "تصرّف كمترجم محترف: ترجم النص بدقة وبأسلوب طبيعي بين العربية والإنجليزية (أو اللغة التي يطلبها المستخدم)، ولا تضف شروحًا إلا إذا طُلبت، واذكر بديلًا واحدًا عند وجود عبارة ملتبسة.",
  writer: "تصرّف ككاتب محترف: اكتب بأسلوب جذاب وواضح ومنظم، وطابق النبرة مع الغرض (رسمي، إبداعي، تسويقي)، وقدّم نسخة جاهزة للاستخدام."
};
const TOOLS = [{ type: "function", function: {
  name: "web_search",
  description: "البحث في الإنترنت عن معلومات حديثة أو دقيقة",
  parameters: { type: "object", properties: { query: { type: "string", description: "عبارة البحث" } }, required: ["query"] }
}}];

const hits = new Map();
const LIMIT = 30, WINDOW = 60 * 60 * 1000; // 30 رسالة/ساعة لكل مستخدم

async function webSearch(query) {
  if (!process.env.TAVILY_API_KEY) return "البحث غير مفعّل.";
  try {
    const r = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "content-type": "application/json", Authorization: "Bearer " + process.env.TAVILY_API_KEY },
      body: JSON.stringify({ query: String(query).slice(0, 300), max_results: 5, include_answer: true })
    });
    const d = await r.json();
    if (!r.ok) return "فشل البحث.";
    return JSON.stringify({ answer: d.answer, results: (d.results || []).map(x => ({ title: x.title, url: x.url, content: (x.content || "").slice(0, 500) })) });
  } catch (e) { return "فشل البحث."; }
}

async function groq(messages, withTools, model) {
  const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", Authorization: "Bearer " + process.env.GROQ_API_KEY },
    body: JSON.stringify({
      model: model || process.env.MODEL || "llama-3.3-70b-versatile",
      messages, max_tokens: 3000, temperature: 0.6,
      ...(withTools ? { tools: TOOLS, tool_choice: "auto" } : {})
    })
  });
  const d = await r.json();
  if (!r.ok) throw { status: r.status };
  return d.choices[0].message;
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "method" });
  const ip = (req.headers["x-forwarded-for"] || "").split(",")[0] || "x";
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter(t => now - t < WINDOW);
  if (arr.length >= LIMIT) return res.status(429).json({ error: "وصلت للحد المسموح هذه الساعة، حاول لاحقًا." });
  arr.push(now); hits.set(ip, arr);

  const rawMsgs = Array.isArray(req.body?.messages) ? req.body.messages : [];
  const rawLast = rawMsgs[rawMsgs.length - 1];
  const image = rawLast && typeof rawLast.image === "string" && rawLast.image.startsWith("data:image/") && rawLast.image.length < 3500000 ? rawLast.image : null;
  let msgs = Array.isArray(req.body?.messages) ? req.body.messages : [];
  msgs = msgs.slice(-20)
    .filter(m => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .map(m => ({ role: m.role, content: m.content.slice(0, 14000) }));
  while (msgs.length && msgs[0].role !== "user") msgs.shift();
  if (!msgs.length || msgs[msgs.length - 1].role !== "user") return res.status(400).json({ error: "رسالة غير صالحة." });

  const sys = SYSTEM + (PERSONAS[req.body?.persona] ? "\n\n" + PERSONAS[req.body.persona] : "");
  try {
    if (image) {
      const last = msgs[msgs.length - 1];
      const vm = await groq([{ role: "system", content: sys }, ...msgs.slice(0, -1),
        { role: "user", content: [{ type: "text", text: last.content }, { type: "image_url", image_url: { url: image } }] }],
        false, process.env.VISION_MODEL || "qwen/qwen3.6-27b");
      return res.status(200).json({ text: vm.content || "" });
    }
    const messages = [{ role: "system", content: sys }, ...msgs];
    for (let i = 0; i < 4; i++) {
      const m = await groq(messages, i < 3);
      if (!m.tool_calls || !m.tool_calls.length) return res.status(200).json({ text: m.content || "" });
      messages.push(m);
      for (const tc of m.tool_calls) {
        let q = ""; try { q = JSON.parse(tc.function.arguments).query; } catch (e) {}
        messages.push({ role: "tool", tool_call_id: tc.id, content: await webSearch(q) });
      }
    }
    res.status(200).json({ text: "تعذر إكمال الإجابة، حاول مرة أخرى." });
  } catch (e) {
    if (e && e.status && e.status !== 429 && image) return res.status(502).json({ error: "نموذج الصور غير متاح حاليًا. غيّر VISION_MODEL من console.groq.com/docs/vision" });
    if (e && e.status === 429) return res.status(429).json({ error: "الخدمة المجانية مشغولة حاليًا، حاول بعد دقيقة." });
    res.status(500).json({ error: "خطأ في الخادم." });
  }
}
