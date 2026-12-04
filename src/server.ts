import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { handleBridge } from "./bridge.js";
import type { BridgeRequest } from "./types.js";
const PORT = Number(process.env.PORT || 3000);
const MAX_BODY_BYTES = 64 * 1024;
function isAuthorized(header: string | undefined): boolean {
  const expected = process.env.BRIDGE_TOKEN;
  if (!expected || !header?.startsWith("Bearer ")) return false;
  const supplied = Buffer.from(header.slice(7));
  const target = Buffer.from(expected);
  return supplied.length === target.length && timingSafeEqual(supplied, target);
}
const server = createServer(async (req, res) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "GET" && req.url === "/health") { res.writeHead(200).end(JSON.stringify({ ok: true, service: "chatgpt-intelligence-bridge" })); return; }
  if (req.method !== "POST" || req.url !== "/v1/bridge") { res.writeHead(404).end(JSON.stringify({ ok: false, error: "Not found" })); return; }
  if (!isAuthorized(req.headers.authorization)) { res.writeHead(401).end(JSON.stringify({ ok: false, error: "Unauthorized" })); return; }
  try {
    const chunks: Buffer[] = []; let size = 0;
    for await (const chunk of req) { const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk); size += part.length; if (size > MAX_BODY_BYTES) { res.writeHead(413).end(JSON.stringify({ ok: false, error: "Payload too large" })); return; } chunks.push(part); }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Partial<BridgeRequest>;
    if (typeof body.text !== "string" || typeof body.local_result !== "string") { res.writeHead(400).end(JSON.stringify({ ok: false, error: "text and local_result are required strings" })); return; }
    const result = await handleBridge({ text: body.text, local_result: body.local_result, session_id: typeof body.session_id === "string" ? body.session_id : undefined });
    res.writeHead(200).end(JSON.stringify(result));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Internal error";
    const status = message.includes("required") || message.includes("maximum") ? 400 : 502;
    console.error(JSON.stringify({ event: "bridge_error", message: message.slice(0, 300) }));
    res.writeHead(status).end(JSON.stringify({ ok: false, error: "Bridge request failed" }));
  }
});
server.listen(PORT, () => console.log(`ChatGPT Intelligence Bridge listening on port ${PORT}`));