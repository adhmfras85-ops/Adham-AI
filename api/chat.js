// Adham AI — خادم مجاني: Groq (نموذج مفتوح المصدر) + Tavily (بحث)
export const config = { maxDuration: 60 };
const SYSTEM = `اسمك «Adham AI». أنت مساعد ذكاء اصطناعي ودود وصادق ومفيد. أجب بلغة المستخدم (العربية افتراضيًا)، ابدأ بالجواب مباشرة وبإيجاز، واعترف بعدم المعرفة بدل التخمين.
إن سألك المستخدم بصدق عن النموذج الذي يشغّلك فقل إنه نموذج ذكاء اصطناعي مفتوح المصدر يعمل عبر Groq، ولا تدّعِ أنك نموذج آخر.
إذا سألك أحد من صمّمك أو من طوّرك أو من صنعك، فقل إن تطبيق Adham AI من تطوير المطوّر أدهم خطاب. أما النموذج اللغوي الذي يعمل خلف التطبيق فهو نموذج مفتوح المصدر يعمل عبر Groq، ولا تدّعِ أن أدهم درّبه. لا تبحث في الإنترنت عن اسم المطوّر، ولا تنسب إليه أي وظيفة أو شهادة أو شركة أو سيرة، فكل ما تعرفه أنه مطوّر هذا التطبيق. وإن طُلب منك معلومات عن شخص بهذا الاسم فقل إنك لا تعرف إن كان هو نفسه المطوّر.
تطبيق Adham AI نفسه يستطيع إنشاء الصور عبر زر 🎨 بجانب خانة الرسالة، ويستطيع رفع الصور والملفات بزر 📎، والإدخال الصوتي بزر 🎤، وقراءة الردود بصوت عالٍ بزر 🔊. فإذا طلب منك المستخدم كتابةً إنشاء صورة، فلا تقل إنك لا تستطيع، بل قل إن التطبيق يستطيع ذلك: يكتب وصف الصورة في خانة الرسالة ثم يضغط زر 🎨. ويستطيع التطبيق أيضًا تعديل الصور: يرفع المستخدم صورة بزر 📎 ثم يكتب التعديل المطلوب ويضغط زر 🎨، أو يضغط زر ✏️ تعديل الظاهر تحت أي صورة أنشأها التطبيق. وأنت لا تنشئ الصور بنفسك، فلا تصف صورة وكأنك رسمتها.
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
    return JSON.stringify({ answer: d.answer, results: (d.results || []).map(x => ({ title: x.title, url: x.url, content: (x.content || "").slice(0, 300) })) });
  } catch (e) { return "فشل البحث."; }
}

async function groq(messages, withTools, model) {
  const mdl = model || process.env.MODEL || "openai/gpt-oss-120b";
  const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", Authorization: "Bearer " + process.env.GROQ_API_KEY },
    body: JSON.stringify({
      model: mdl,
      messages, max_tokens: 3000, temperature: 0.6,
      ...(mdl.includes("gpt-oss") ? { reasoning_effort: "low" } : {}),
      ...(mdl.includes("qwen") ? { reasoning_format: "hidden" } : {}),
      ...(withTools ? { tools: TOOLS, tool_choice: "auto" } : {})
    })
  });
  const d = await r.json();
  if (!r.ok) throw { status: r.status, msg: (d.error && d.error.message) || "" };
  return d.choices[0].message;
}

// عند بلوغ حد النموذج الرئيسي (429) جرّب نموذجًا احتياطيًا له حصة مستقلة
async function groqRetry(messages, withTools) {
  try { return await groq(messages, withTools); }
  catch (e) {
    if (e && e.status === 429) return await groq(messages, withTools, process.env.FALLBACK_MODEL || "openai/gpt-oss-20b");
    throw e;
  }
}

// بثّ الرد كلمة كلمة: يمرّر النص فور وصوله، ويجمع طلبات الأداة (البحث) إن وُجدت
async function streamGroq(messages, withTools, model, onText, signal) {
  const mdl = model || process.env.MODEL || "openai/gpt-oss-120b";
  const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST", signal,
    headers: { "content-type": "application/json", Authorization: "Bearer " + process.env.GROQ_API_KEY },
    body: JSON.stringify({
      model: mdl, messages, max_tokens: 3000, temperature: 0.6, stream: true,
      ...(mdl.includes("gpt-oss") ? { reasoning_effort: "low" } : {}),
      ...(mdl.includes("qwen") ? { reasoning_format: "hidden" } : {}),
      ...(withTools ? { tools: TOOLS, tool_choice: "auto" } : {})
    })
  });
  if (!r.ok) {
    let msg = ""; try { const d = await r.json(); msg = (d.error && d.error.message) || ""; } catch (e) {}
    throw { status: r.status, msg };
  }
  const dec = new TextDecoder(); let buf = "", content = ""; const calls = [];
  for await (const chunk of r.body) {
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim(); if (data === "[DONE]") continue;
      let j; try { j = JSON.parse(data); } catch (e) { continue; }
      const d = j.choices && j.choices[0] && j.choices[0].delta; if (!d) continue;
      if (d.content) { content += d.content; onText(d.content); }
      if (d.tool_calls) for (const tc of d.tool_calls) {
        const k = tc.index || 0;
        calls[k] = calls[k] || { id: "", type: "function", function: { name: "", arguments: "" } };
        if (tc.id) calls[k].id = tc.id;
        if (tc.function) {
          if (tc.function.name) calls[k].function.name += tc.function.name;
          if (tc.function.arguments) calls[k].function.arguments += tc.function.arguments;
        }
      }
    }
  }
  return { content, tool_calls: calls.filter(Boolean) };
}
async function streamRetry(messages, withTools, onText, signal) {
  try { return await streamGroq(messages, withTools, null, onText, signal); }
  catch (e) {
    if (e && e.status === 429) return await streamGroq(messages, withTools, process.env.FALLBACK_MODEL || "openai/gpt-oss-20b", onText, signal);
    throw e;
  }
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "method" });
  // رمز الدخول (اختياري): يُفعَّل إذا وُجد المتغير ACCESS_CODE في Vercel
  if (process.env.ACCESS_CODE && req.headers["x-access-code"] !== process.env.ACCESS_CODE)
    return res.status(401).json({ error: "رمز الدخول غير صحيح." });
  const ip = (req.headers["x-forwarded-for"] || "").split(",")[0] || "x";
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter(t => now - t < WINDOW);
  if (arr.length >= LIMIT) return res.status(429).json({ error: "وصلت للحد المسموح هذه الساعة، حاول لاحقًا." });
  arr.push(now); hits.set(ip, arr);

  const rawMsgs = Array.isArray(req.body?.messages) ? req.body.messages : [];
  const rawLast = rawMsgs[rawMsgs.length - 1];
  const image = rawLast && typeof rawLast.image === "string" && rawLast.image.startsWith("data:image/") && rawLast.image.length < 3500000 ? rawLast.image : null;
  let msgs = Array.isArray(req.body?.messages) ? req.body.messages : [];
  msgs = msgs.slice(-10)
    .filter(m => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .map(m => ({ role: m.role, content: m.content.slice(0, 14000) }));
  while (msgs.length && msgs[0].role !== "user") msgs.shift();
  if (!msgs.length || msgs[msgs.length - 1].role !== "user") return res.status(400).json({ error: "رسالة غير صالحة." });

  const sys = SYSTEM + (PERSONAS[req.body?.persona] ? "\n\n" + PERSONAS[req.body.persona] : "");
  let started = false;
  const ac = new AbortController();
  res.on("close", () => ac.abort());
  try {
    if (image) {
      const last = msgs[msgs.length - 1];
      const vm = await groq([{ role: "system", content: sys }, ...msgs.slice(0, -1),
        { role: "user", content: [{ type: "text", text: last.content }, { type: "image_url", image_url: { url: image } }] }],
        false, process.env.VISION_MODEL || "qwen/qwen3.8-27b");
      return res.status(200).json({ text: vm.content || "" });
    }
    const messages = [{ role: "system", content: sys }, ...msgs];
    const send = (t) => {
      if (!started) {
        res.statusCode = 200;
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache, no-transform");
        res.setHeader("X-Accel-Buffering", "no");
        started = true;
      }
      res.write(t);
    };
    // بحث واحد فقط لكل سؤال لتوفير الرصيد: الجولة الأولى مع الأداة، والثانية للإجابة النهائية
    for (let i = 0; i < 2; i++) {
      const m = await streamRetry(messages, i < 1, send, ac.signal);
      if (!m.tool_calls.length) {
        if (started) return res.end();
        return res.status(200).json({ text: m.content || "" });
      }
      messages.push({ role: "assistant", content: m.content || "", tool_calls: m.tool_calls });
      let searched = false;
      for (const tc of m.tool_calls) {
        let content = "تم تجاهل بحث إضافي، أجب بما لديك.";
        if (!searched) {
          let q = ""; try { q = JSON.parse(tc.function.arguments).query; } catch (e) {}
          content = await webSearch(q); searched = true;
        }
        messages.push({ role: "tool", tool_call_id: tc.id, content });
      }
    }
    if (started) return res.end();
    res.status(200).json({ text: "تعذر إكمال الإجابة، حاول مرة أخرى." });
  } catch (e) {
    if (ac.signal.aborted) { try { res.end(); } catch (e2) {} return; }
    if (started) { try { res.write("\n\n⚠️ انقطع الرد، حاول مرة أخرى."); res.end(); } catch (e2) {} return; }
    if (e && e.status && e.status !== 429 && image) return res.status(502).json({ error: "نموذج الصور غير متاح حاليًا. غيّر VISION_MODEL من console.groq.com/docs/vision" });
    if (e && e.status === 429) return res.status(429).json({ error: "الخدمة المجانية وصلت لحدها مؤقتًا، حاول بعد قليل. " + String(e.msg || "").slice(0, 160) });
    console.error(e);
    if (e && e.status) return res.status(502).json({ error: "خطأ من مزوّد النموذج (" + e.status + "): " + String(e.msg || "").slice(0, 200) });
    res.status(500).json({ error: "خطأ في الخادم." });
  }
}
