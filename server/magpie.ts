import { magpieEndpoint, nodeAbort, request, type ResolvedConnection } from "./connection";

type Block = { type: string; text?: string; mimeType?: string; data?: string; uri?: string };
type Result = {
  content?: Block[];
  structuredContent?: Record<string, unknown>;
  _meta?: { "usemagpie.ai/pending"?: string; "usemagpie.ai/files"?: { url: string; inline?: boolean }[] };
  isError?: boolean;
};

async function openMcp(config: ResolvedConnection, signal: AbortSignal) {
  const url = magpieEndpoint(config.base);
  const headers = new Headers(config.headers);
  headers.set("Content-Type", "application/json");
  headers.set("Accept", "application/json, text/event-stream");
  let nextId = 1;

  async function rpc(method: string, params: unknown, notification = false) {
    const id = notification ? undefined : nextId++;
    const response = await request(url, {
      method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    }, signal);
    const session = response.headers.get("mcp-session-id");
    if (session) headers.set("Mcp-Session-Id", session);
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Magpie 图片 MCP 返回 HTTP ${response.status}。请核对网关地址和 Key 权限。`);
    }
    if (notification) return;
    const text = await response.text();
    const sse = response.headers.get("content-type")?.includes("text/event-stream");
    const messages = sse ? text.split(/\r?\n\r?\n/).map(event => event.split(/\r?\n/)
      .filter(line => line.startsWith("data:")).map(line => line.slice(5).trimStart()).join("\n")).filter(Boolean) : [text];
    for (const message of messages) {
      const reply = JSON.parse(message);
      if (reply.id !== id) continue;
      if (reply.error) throw new Error(`Magpie 图片 MCP 请求失败（${reply.error.code}）。`);
      return reply.result;
    }
    throw new Error("Magpie 图片 MCP 没有返回对应的响应。");
  }

  try {
    const init = await rpc("initialize", {
      protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "paseo-image-studio", version: "0.1.0" },
    });
    headers.set("MCP-Protocol-Version", init.protocolVersion);
    await rpc("notifications/initialized", undefined, true);
    return { rpc, close };
  } catch (error) {
    await close();
    throw error;
  }

  async function close() {
    if (!headers.has("Mcp-Session-Id")) return;
    await fetch(url, { method: "DELETE", headers, redirect: "error", signal: nodeAbort.timeout(3000) })
      .then(response => response.body?.cancel()).catch(() => undefined);
  }
}

export async function magpieModels(config: ResolvedConnection, signal: AbortSignal): Promise<string[]> {
  const client = await openMcp(config, signal);
  try {
    const result = await client.rpc("tools/list", {});
    const model = result.tools?.find((tool: { name: string }) => tool.name === "generate_image")?.inputSchema?.properties?.model;
    if (!model) throw new Error("该 Magpie API 没有提供 generate_image 工具。");
    return (model.enum ?? []).filter((id: unknown): id is string => typeof id === "string");
  } finally {
    await client.close();
  }
}

export type ImageSource = { base64: string } | { url: string };

export async function magpieGenerate(config: ResolvedConnection, args: Record<string, unknown>, signal: AbortSignal) {
  const client = await openMcp(config, signal);
  try {
    let result: Result = await client.rpc("tools/call", { name: "generate_image", arguments: args });
    for (;;) {
      const blocks = result.content ?? [];
      const text = blocks.filter(block => block.type === "text").map(block => block.text ?? "").join("\n");
      if (result.isError) throw new Error(cleanMessage(text, config));

      const inline = blocks.flatMap(block => block.type === "image" && block.data ? [{ base64: block.data }] : []);
      const urls = blocks.flatMap(block => block.type === "resource_link" && block.uri ? [block.uri] : []);
      const structured = result.structuredContent;
      if (typeof structured?.url === "string") urls.push(structured.url);
      for (const match of text.matchAll(/https?:\/\/[^\s<>"`\])]+/g)) {
        try {
          const candidate = new URL(match[0]);
          if (candidate.origin === config.base.origin) urls.push(candidate.href);
        } catch { /* Ignore prose that is not a URL. */ }
      }
      const servedModel = typeof structured?.model === "string" ? structured.model
        : text.match(/^Generated with ([\w.\/-]+?)\.\s/m)?.[1];
      const files = result._meta?.["usemagpie.ai/files"];
      if (files?.length) {
        const embedded = inline[Symbol.iterator]();
        const sources: ImageSource[] = files.map(file =>
          (file.inline && embedded.next().value) || { url: file.url });
        return { sources, servedModel };
      }
      const links = [...new Set(urls)].map(url => ({ url }));
      const count = Number(args.n ?? 1);
      const sources: ImageSource[] = inline.length >= count || inline.length >= links.length ? inline : links;
      if (sources.length) return { sources, servedModel };

      const job = result._meta?.["usemagpie.ai/pending"] ?? (typeof structured?.id === "string" ? structured.id
        : text.match(/generation_result with id ["`]([\w.-]+)["`]/i)?.[1]);
      if (!job) throw new Error(`Magpie 未返回图片或可查询的任务 ID。${text ? ` ${cleanMessage(text, config)}` : ""}`);
      await new Promise<void>((resolve, reject) => {
        if (signal.aborted) return reject(new Error(`等待 Magpie 任务 ${job} 超时。`));
        const onAbort = () => { clearTimeout(timer); reject(new Error(`等待 Magpie 任务 ${job} 超时。`)); };
        const timer = setTimeout(() => { signal.removeEventListener("abort", onAbort); resolve(); }, 1500);
        signal.addEventListener("abort", onAbort, { once: true });
      });
      result = await client.rpc("tools/call", { name: "generation_result", arguments: { id: job } });
    }
  } finally {
    await client.close();
  }
}

export function cleanMessage(message: string, config: ResolvedConnection) {
  let text = message;
  for (const [name, value] of config.headers) {
    if (!/authorization|key|token|secret|cookie/i.test(name)) continue;
    for (const secret of [value, value.replace(/^Bearer\s+/i, "")]) {
      if (secret) text = text.replaceAll(secret, "[隐藏]");
    }
  }
  return text.replace(/(https?:\/\/[^\s?]+)\?[^\s]+/g, "$1?[隐藏]")
    .replace(/\b(?:Bearer\s+\S+|sk-[\w-]{12,})/gi, "[隐藏]").slice(0, 700)
    || "图片服务返回错误。";
}
