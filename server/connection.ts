import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { parse } from "smol-toml";
import type { Connection } from "../shared/image";

type Provider = {
  base_url?: string;
  env_key?: string;
  requires_openai_auth?: boolean;
  experimental_bearer_token?: string;
  http_headers?: Record<string, string>;
  env_http_headers?: Record<string, string>;
};

type CodexConfig = {
  model_provider?: string;
  profile?: string;
  profiles?: Record<string, { model_provider?: string }>;
  model_providers?: Record<string, Provider>;
};

export type ResolvedConnection = {
  kind: "magpie" | "images";
  base: URL;
  headers: Headers;
};

export const nodeAbort = AbortSignal as typeof AbortSignal & {
  timeout(milliseconds: number): AbortSignal;
  any(signals: AbortSignal[]): AbortSignal;
};

export function apiBase(rawUrl: string) {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("请输入有效的 API Base URL。");
  }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !(loopback && url.protocol === "http:")) ||
      url.username || url.password || url.search || url.hash) {
    throw new Error("API Base 需使用 HTTPS，本机回环可用 HTTP。请将凭据填在 Key 字段。");
  }
  url.pathname = url.pathname.replace(/\/+$/, "");
  return url;
}

export function endpoint(base: URL, suffix: string) {
  const url = new URL(base);
  url.pathname = url.pathname.replace(/\/$/, "") + suffix;
  return url;
}

export function magpieEndpoint(base: URL) {
  const url = new URL(base);
  url.pathname = url.pathname.replace(/\/$/, "");
  if (!url.pathname.endsWith("/mcp/magpie/image")) {
    url.pathname = url.pathname.replace(/\/v1$/, "") + "/mcp/magpie/image";
  }
  return url;
}

async function readConfig(filename: string): Promise<CodexConfig> {
  try {
    return parse((await readFile(filename, "utf8")).replace(/^\uFEFF/, "")) as CodexConfig;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new Error("无法读取 Codex 的 provider 配置。请检查配置文件或改用自定义 API。");
  }
}

export async function resolveConnection(connection: Connection): Promise<ResolvedConnection> {
  if (connection.kind !== "current") {
    const useEnvBase = !connection.baseUrl;
    const base = apiBase(connection.baseUrl || process.env.IMAGE_API_BASE_URL || "");
    const key = connection.apiKey || (useEnvBase ? process.env.IMAGE_API_KEY : undefined);
    const headers = new Headers();
    if (key) headers.set("Authorization", `Bearer ${key}`);
    return { kind: connection.kind, base, headers };
  }

  const home = process.env.CODEX_HOME || join(homedir(), ".codex");
  const config = await readConfig(join(home, "config.toml"));
  const profile = config.profile ? config.profiles?.[config.profile] : undefined;
  const id = profile?.model_provider ?? config.model_provider ?? "openai";
  const provider = config.model_providers?.[id];
  const kind = id === "magpie" ? "magpie" : "images";
  const base = apiBase(provider?.base_url ?? (id === "openai"
    ? process.env.OPENAI_BASE_URL || "https://api.openai.com/v1"
    : ""));
  const headers = new Headers(provider?.http_headers);
  for (const [name, variable] of Object.entries(provider?.env_http_headers ?? {})) {
    const value = process.env[variable];
    if (value) headers.set(name, value);
  }
  const key = provider?.env_key ? process.env[provider.env_key]
    : provider?.experimental_bearer_token ?? (id === "openai" || provider?.requires_openai_auth
      ? process.env.OPENAI_API_KEY : undefined);
  if (key) headers.set("Authorization", `Bearer ${key}`);
  if (id === "openai" && !headers.has("Authorization")) {
    throw new Error("当前 Codex 使用 OpenAI，未找到 OPENAI_API_KEY。可改用自定义 API 并填写其 Key。");
  }
  if (provider?.env_key && !key) throw new Error("当前 Codex provider 的 Key 环境变量在 Paseo daemon 中不可用。");
  return { kind, base, headers };
}

export async function request(url: URL, init: RequestInit, signal: AbortSignal) {
  try {
    return await fetch(url, { ...init, signal, redirect: "error" });
  } catch {
    if (signal.aborted) throw new Error("图片请求已取消或超时。若服务已受理，请先查看服务端任务记录。");
    throw new Error("无法连接图片服务，或该地址返回了重定向。请核对 API Base。");
  }
}
