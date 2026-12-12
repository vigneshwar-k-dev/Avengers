// LearnTrack AI server: keeps your API key out of the browser
const http = require("http");
const ALLOWED = ["http://127.0.0.1:5500", "http://localhost:5500"];

async function askGemini(prompt) {
  const url = "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent";
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json" } }),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error?.message || "AI request failed");
  const items = JSON.parse(body.candidates[0].content.parts[0].text);
  return items.filter((item) => typeof item === "string").slice(0, 40);
}

function buildPrompt({ role, months, level, topic }) {
  const student = `The student's level is ${String(level || "Beginner").slice(0, 20)} and their goal is "${String(role).slice(0, 100)}". Match the difficulty to that level.`;
  const format = "Reply with only a JSON array of strings, each under 70 characters.";
  if (topic) {
    return `${student} For "${String(topic).slice(0, 100)}", list 3 Basic, 4 Intermediate and 5 Advanced questions or tasks, each starting with its difficulty. ${format}`;
  }
  return `${student} Plan ${Number(months) || 3} months. First give 12 to 20 concepts as "Basic - concept", "Intermediate - concept" or "Advanced - concept". Then give exactly 3 basic, 4 intermediate and 5 advanced practice questions as "Problem solving: Basic - question" (using the matching difficulty). ${format}`;
}

http.createServer((req, res) => {
  const origin = req.headers.origin;
  const send = (status, data) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(data));
  };
  if (!ALLOWED.includes(origin)) return send(403, { error: "Open the site with Live Server on port 5500." });
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Headers", "content-type");
  if (req.method === "OPTIONS") return res.writeHead(204).end();
  if (req.method !== "POST") return send(404, { error: "Not found" });

  let raw = "";
  req.on("data", (chunk) => {
    raw += chunk;
    if (raw.length > 5000) req.destroy();
  });
  req.on("end", async () => {
    try {
      send(200, { items: await askGemini(buildPrompt(JSON.parse(raw))) });
    } catch (error) {
      console.error(error);
      send(500, { error: error.message });
    }
  });
}).listen(3000, "127.0.0.1", () => console.log("AI server running on http://127.0.0.1:3000"));