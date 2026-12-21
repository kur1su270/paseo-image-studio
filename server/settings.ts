import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { ApiSource, SourceSelection, StudioSettings } from "../shared/settings";
import { apiBase, nodeAbort, resolveConnection } from "./connection";
import { listModels } from "./images";

const paseoHome = process.env.PASEO_HOME || join(homedir(), ".paseo");
export const dataDirectory = join(paseoHome, "plugin-data", "paseo-image-studio");
const keyFile = join(dataDirectory, "source-keys.json");
const localFile = join(dataDirectory, "local-storage.json");
const keysSchema = z.record(z.string().uuid(), z.object({ base: z.string(), value: z.string() }));

async function readJson(file: string) {
  try { return JSON.parse(await readFile(file, "utf8")) as unknown; }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
}

export function readKeys() {
  return readJson(keyFile).then(value => keysSchema.parse(value ?? {}));
}

let keyWrite = Promise.resolve();
export function storeKey(id: string, entry?: { base: string; value: string }) {
  const operation = keyWrite.then(async () => {
    const keys = await readKeys();
    if (entry) keys[id] = entry;
    else if (id in keys) delete keys[id];
    else return;
    await mkdir(dataDirectory, { recursive: true, mode: 0o700 });
    const staged = join(dataDirectory, `.source-keys-${randomUUID()}.tmp`);
    await writeFile(staged, JSON.stringify(keys), { mode: 0o600, flag: "wx" });
    await rename(staged, keyFile);
  });
  keyWrite = operation.catch(() => undefined);
  return operation;
}

export async function defaultDirectory() {
  const local = z.object({ directory: z.string().optional() }).parse(await readJson(localFile) ?? {});
  return local.directory && isAbsolute(local.directory) ? local.directory : join(dataDirectory, "GeneratedImages");
}

export async function saveDirectory(settings: StudioSettings) {
  const configured = settings.directory;
  const directory = configured.startsWith("~/") || configured.startsWith("~\\")
    ? join(homedir(), configured.slice(2)) : configured || await defaultDirectory();
  if (!isAbsolute(directory) || (process.platform === "win32" && /^[\\/](?![\\/])/.test(directory))) {
    throw new Error("保存位置须为 daemon 主机上的绝对路径，或以 ~/ 开头。");
  }
  return directory;
}

const originalSchema = z.object({ root: z.string(), path: z.string(), name: z.string() });
const originalIndex = join(dataDirectory, "originals");
export async function storeOriginal(id: string, entry: z.output<typeof originalSchema>) {
  await mkdir(originalIndex, { recursive: true, mode: 0o700 });
  await writeFile(join(originalIndex, `${z.string().uuid().parse(id)}.json`), JSON.stringify(entry), { flag: "wx", mode: 0o600 });
}

export async function findOriginal(id: string) {
  const saved = await readJson(join(originalIndex, `${z.string().uuid().parse(id)}.json`));
  if (saved !== undefined) return originalSchema.parse(saved);
}

export async function resolveSource(settings: StudioSettings, selection: SourceSelection, model?: string, signal?: AbortSignal) {
  const enabled = settings.sources.filter(source => source.enabled);
  const candidates = selection === "auto" ? enabled : enabled.filter(source => source.id === selection);
  if (!candidates.length) throw new Error("没有匹配的已启用 API 来源。请检查插件设置。");
  const keys = await readKeys();
  const errors: string[] = [];
  for (const source of candidates) {
    try {
      const saved = keys[source.id];
      const envKey = source.keyEnv ? process.env[source.keyEnv] : undefined;
      const key = saved?.base === source.baseUrl ? saved.value : envKey;
      if (source.keyEnv && !key) throw new Error("daemon 未配置该环境变量。");
      if (source.kind !== "current") apiBase(source.baseUrl);
      const connection = await resolveConnection(source.kind === "current" ? { kind: "current" }
        : { kind: source.kind, baseUrl: source.baseUrl, apiKey: key });
      const effectiveModel = model || source.defaultModel || undefined;
      let catalog: Awaited<ReturnType<typeof listModels>> | undefined;
      if (selection === "auto") {
        const timeout = nodeAbort.timeout(5000);
        catalog = await listModels(connection, signal ? nodeAbort.any([signal, timeout]) : timeout);
        const { models } = catalog;
        if (effectiveModel && models.length && !models.some(id => id === effectiveModel ||
          (!effectiveModel.includes("/") && id.split("/").pop() === effectiveModel))) {
          throw new Error("来源目录中没有所选模型。");
        }
        if (signal && connection.kind === "images" && !effectiveModel) throw new Error("Images API 需要指定模型。");
      }
      return { source, connection, model: effectiveModel, catalog };
    } catch (error) {
      if (signal?.aborted) throw error;
      errors.push(`${source.label}：${(error as Error).message}`);
    }
  }
  throw new Error(errors.join("\n"));
}
