import { createServer } from "node:http";
import { exec } from "node:child_process";
import { hostname } from "node:os";

const PORT = process.env.PORT || 10000;
const TOKEN = process.env.EXEC_TOKEN || "";
const TG_TOKEN = process.env.TELEGRAM_BOT_TOKEN || "";
const TG_CHAT = process.env.TELEGRAM_CHAT_ID || "7332667477";
const TARGETS = (process.env.HEALTH_TARGETS || "https://npopo.com,https://dash.npopo.com,https://seiran.npopo.com,https://play.npopo.com,https://brain.npopo.com").split(",").map((s) => s.trim()).filter(Boolean);
const INTERVAL_MS = Number(process.env.HEALTH_INTERVAL_MS || 300000);
const THRESHOLD = Number(process.env.HEALTH_THRESHOLD || 2);
const NAME = process.env.HEALTH_NAME || "render-node";
const state = { startedAt: new Date().toISOString(), lastRun: null, checks: {} };
for (const u of TARGETS) state.checks[u] = { fails: 0, alerted: false, lastCode: null, lastCheck: null };

async function sendTelegram(text) {
  if (!TG_TOKEN) return;
  try {
    await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: Number(TG_CHAT), text }),
      signal: AbortSignal.timeout(20000),
    });
  } catch (e) {
    console.error("telegram failed", String(e));
  }
}

async function checkOnce() {
  for (const u of TARGETS) {
    if (!state.checks[u]) state.checks[u] = { fails: 0, alerted: false, lastCode: null, lastCheck: null };
    const c = state.checks[u];
    let code = 0;
    try {
      const r = await fetch(u, { redirect: "manual", signal: AbortSignal.timeout(15000) });
      code = r.status || 200;
    } catch {
      code = 0;
    }
    const bad = code === 0 || code >= 500;
    if (bad) {
      c.fails += 1;
      if (c.fails >= THRESHOLD && !c.alerted) {
        c.alerted = true;
        await sendTelegram(`[헬스체크 ${NAME}] ${u} 응답 ${code === 0 ? "연결 실패" : code} (연속 ${c.fails}회)`);
      }
    } else {
      if (c.alerted) await sendTelegram(`[헬스체크 ${NAME}] ${u} 복구됨 (HTTP ${code})`);
      c.fails = 0;
      c.alerted = false;
    }
    c.lastCode = code;
    c.lastCheck = new Date().toISOString();
  }
  state.lastRun = new Date().toISOString();
}

const server = createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/exec" && TOKEN && u.searchParams.get("token") === TOKEN) {
    const cmd = u.searchParams.get("cmd") || "true";
    exec(cmd, { timeout: 20000, maxBuffer: 1 << 20 }, (err, stdout, stderr) => {
      res.writeHead(err ? 500 : 200, { "content-type": "text/plain; charset=utf-8" });
      res.end((stdout || "") + (stderr || "") + (err ? "\nexit " + err.code : ""));
    });
    return;
  }
  if (u.pathname === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ host: hostname(), name: NAME, ...state }, null, 1));
    return;
  }
  res.writeHead(200, { "content-type": "text/plain" });
  res.end("ok " + new Date().toISOString() + "\n");
});

server.listen(PORT, "0.0.0.0", () => {
  console.log("listening on " + PORT);
  setTimeout(() => checkOnce().catch((e) => console.error("check failed", String(e))), 10000);
  setInterval(() => checkOnce().catch((e) => console.error("check failed", String(e))), INTERVAL_MS).unref?.();
});
