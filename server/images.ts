import { randomUUID } from "node:crypto";
import { Blob } from "node:buffer";
import { lstat, mkdir, open, readFile, realpath, stat, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { ImageFile, ImageRequest, ImageResult } from "../shared/image";
import { defaultTemplate, validPathPiece, validTemplate } from "../shared/settings";
import { apiBase, endpoint, request, type ResolvedConnection } from "./connection";
import { cleanMessage, magpieGenerate, magpieModels, type ImageSource } from "./magpie";

const maxFileBytes = 32 * 1024 * 1024;

export async function listModels(config: ResolvedConnection, signal: AbortSignal) {
  if (config.kind === "magpie") {
    return { models: await magpieModels(config, signal), status: "已连接 Magpie 图片 MCP", catalogStatus: "magpie" as const };
  }
  const response = await request(endpoint(config.base, "/models"), { headers: config.headers }, signal);
  if ([404, 405].includes(response.status)) return { models: [], status: "该接口未公开模型目录，请填写模型 ID", catalogStatus: "unlisted" as const };
  if (!response.ok) throw new Error(`模型目录返回 HTTP ${response.status}。`);
  const data = await response.json() as { data?: { id?: string }[] };
  const ids = Array.isArray(data.data) ? data.data.map(model => model.id).filter((id): id is string => typeof id === "string") : [];
  return { models: [...new Set(ids.filter(id => /image|banana|dall-e|flux|ideogram|recraft|seedream/i.test(id)))],
    status: "已读取图像模型目录，也可手动填写模型 ID", catalogStatus: "images" as const };
}

export function imageApiSize(input: ImageRequest) {
  if (input.size === "auto" || input.size?.includes("x")) return input.size;
  if (!input.size && (!input.resolution || input.resolution === "auto")) return undefined;
  const [width, height] = (input.size ?? "1:1").split(":").map(Number);
  if (width === height && (!input.resolution || input.resolution === "auto")) return "1024x1024";
  const longEdge = input.resolution === "4K" ? 4096 : input.resolution === "2K" ? 2048 : 1024;
  const capsAt3840 = /^gpt-image-2(?:$|-2026)/i.test(input.model ?? "");
  const alignment = /^gpt-image-2/i.test(input.model ?? "") ? 16 : 1;
  const divisor = greatestCommonDivisor(width, height);
  const unitWidth = width / divisor * alignment;
  const unitHeight = height / divisor * alignment;
  const maxSide = Math.max(unitWidth, unitHeight);
  let multiplier = Math.floor(Math.min(longEdge, capsAt3840 ? 3840 : longEdge) / maxSide);
  if (capsAt3840) multiplier = Math.min(multiplier, Math.floor(Math.sqrt(8294400 / (unitWidth * unitHeight))));
  if (multiplier < 1) throw new Error("该比例与分辨率无法换算为像素尺寸。请填入明确的宽x高。");
  return `${unitWidth * multiplier}x${unitHeight * multiplier}`;
}

export function imageType(bytes: Buffer) {
  if (bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return { ext: "png", mime: "image/png", width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) {
    let offset = 2;
    while (offset + 8 < bytes.length && bytes[offset] === 255) {
      const marker = bytes[offset + 1];
      if (marker === 255) { offset++; continue; }
      if (marker === 218 || marker === 217) break;
      const length = bytes.readUInt16BE(offset + 2);
      if (length >= 8 && [192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker)) {
        return { ext: "jpg", mime: "image/jpeg", width: bytes.readUInt16BE(offset + 7), height: bytes.readUInt16BE(offset + 5) };
      }
      if (length < 2) break;
      offset += length + 2;
    }
    return { ext: "jpg", mime: "image/jpeg" };
  }
  if (bytes.length >= 30 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") {
    const ext = "webp", mime = "image/webp";
    const chunk = bytes.toString("ascii", 12, 16);
    if (chunk === "VP8X") return { ext, mime, width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 };
    if (chunk === "VP8L") {
      const size = bytes.readUInt32LE(21);
      return { ext, mime, width: (size & 0x3fff) + 1, height: ((size >>> 14) & 0x3fff) + 1 };
    }
    if (chunk === "VP8 ") return { ext, mime, width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
    return { ext, mime };
  }
  throw new Error("图片服务返回了无法识别的图片。支持 PNG、JPEG 和 WebP。");
}

function greatestCommonDivisor(left: number, right: number): number {
  let a = Math.abs(left);
  let b = Math.abs(right);
  while (b) [a, b] = [b, a % b];
  return a || 1;
}

function resolutionName(width: number, height: number) {
  const longestEdge = Math.max(width, height);
  if (longestEdge >= 3200 || width * height >= 6_000_000) return "4K";
  return longestEdge > 1536 ? "2K" : "1K";
}

function modelName(model?: string) {
  const withoutProvider = model?.split("/").pop() || "unknown-model";
  return withoutProvider.replace(/[<>:"/\\|?*\x00-\x1f]/g, "-").replace(/\s+/g, "-").slice(0, 120);
}

function localTimestamp(date = new Date()) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

export async function persistGeneratedImages(
  images: { file: ImageFile; bytes: Buffer }[],
  model: string | undefined,
  directory: string,
  template = defaultTemplate,
) {
  if (!validTemplate(template)) throw new Error("图片命名规则无效。");
  await mkdir(directory, { recursive: true });
  const root = await realpath(directory);
  const batchModel = modelName(model);
  for (let attempt = 0; ; attempt++) {
    const batchTime = new Date();
    const timestamp = localTimestamp(batchTime);
    const names = images.map(({ file }, index) => {
      const { width, height } = file;
      if (!width || !height) throw new Error(`无法读取第 ${index + 1} 张图片的实际尺寸。`);
      const divisor = greatestCommonDivisor(width, height);
      const ext = file.name.split(".").pop() || "png";
      const values: Record<string, string | number> = {
        timestamp, date: timestamp.slice(0, 8), model: batchModel, width, height, ext,
        ratio: `${width / divisor}-${height / divisor}`, resolution: resolutionName(width, height), index: index + 1,
      };
      const pieces = template.split(/[\\/]/).map(piece => piece.replace(/\{([a-z]+)\}/g, (_, token: string) => String(values[token])));
      const last = pieces.length - 1;
      if (!template.split(/[\\/]/)[last].endsWith(".{ext}")) pieces[last] += `.${ext}`;
      if (attempt && !/\{timestamp\}/.test(template)) pieces[last] = pieces[last].replace(/(\.[^.]+)$/, `-${timestamp}-${index + 1}$1`);
      if (!pieces.every(piece => validPathPiece(piece) && Buffer.byteLength(piece) <= 240)) throw new Error("命名规则生成了无效或过长的文件名。");
      return pieces;
    });
    const seen = new Set<string>();
    for (const [index, pieces] of names.entries()) {
      const last = pieces.length - 1;
      let candidate = pieces.join("/").toLowerCase();
      while (seen.has(candidate)) {
        pieces[last] = pieces[last].replace(/(\.[^.]+)$/, `-${index + 1}$1`);
        candidate = pieces.join("/").toLowerCase();
      }
      seen.add(candidate);
    }
    const reserved: string[] = [];
    try {
      for (const [index, image] of images.entries()) {
        const pieces = names[index];
        let parent = root;
        for (const piece of pieces.slice(0, -1)) {
          const next = join(parent, piece);
          await mkdir(next).catch(error => { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; });
          parent = await realpath(next);
          if (!inside(root, parent)) throw new Error("生成图片的子路径超出保存目录。");
        }
        const path = join(parent, pieces[pieces.length - 1]);
        const file = await open(path, "wx");
        reserved.push(path);
        try { await file.writeFile(image.bytes); } finally { await file.close(); }
      }
      for (const [index, image] of images.entries()) image.file.name = names[index].slice(-1)[0];
      return { root, paths: reserved };
    } catch (error) {
      await Promise.all(reserved.map(path => unlink(path).catch(() => undefined)));
      if ((error as NodeJS.ErrnoException).code !== "EEXIST" || attempt >= 10) {
        throw new Error(`无法保存生成图片到 ${directory}。${(error as Error).message}`);
      }
      await delay(Math.max(0, batchTime.getTime() + 1000 - batchTime.getMilliseconds() - Date.now()));
    }
  }
}

export async function readGeneratedImage(path: string, directory: string) {
  const canonicalDirectory = await realpath(directory);
  const canonicalPath = await realpath(path);
  if (!inside(canonicalDirectory, canonicalPath)) throw new Error("图片文件不在生成图片目录中。");
  const info = await lstat(canonicalPath);
  if (!info.isFile() || info.size > maxFileBytes) throw new Error("原图文件无效或超过 32 MiB。");
  return readFile(canonicalPath);
}

async function download(url: URL, signal: AbortSignal) {
  const response = await request(url, {}, signal);
  if (!response.ok || !response.body) throw new Error(`读取图片链接失败（HTTP ${response.status}）。`);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, length);
      length += value.length;
      if (length > maxFileBytes) throw new Error("单张图片超过 32 MiB。");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

function inside(root: string, file: string) {
  const rest = relative(root, file);
  return rest !== ".." && !rest.startsWith(`..${sep}`) && !isAbsolute(rest);
}

async function readReference(value: string, cwd: string, signal: AbortSignal) {
  if (/^https?:\/\//i.test(value)) return download(imageUrl(value), signal);
  let path: string;
  try {
    path = await realpath(resolve(cwd, value));
  } catch {
    throw new Error("找不到参考图。请使用工作区文件、Paseo 附件路径或 HTTP/HTTPS 图片地址。");
  }
  const home = process.env.PASEO_HOME || join(homedir(), ".paseo");
  const attachmentDirs = await Promise.all(["uploads", "paseo-attachments"].map(async name => {
    const directory = join(home, name);
    return realpath(directory).catch(() => directory);
  }));
  if (!inside(cwd, path) && !attachmentDirs.some(directory => inside(directory, path))) {
    throw new Error("参考图文件需位于当前工作区或 Paseo 附件目录。");
  }
  const info = await stat(path);
  if (!info.isFile() || info.size > maxFileBytes) throw new Error("参考图必须是 32 MiB 以内的图片文件。");
  return readFile(path, { signal });
}

async function callImages(config: ResolvedConnection, input: ImageRequest, images: Buffer[], signal: AbortSignal) {
  if (!input.model) throw new Error("自定义 Images API 需要填写模型 ID。");
  const fields: Record<string, string | number | undefined> = {
    model: input.model, prompt: input.prompt, n: input.n, size: imageApiSize(input),
    quality: input.quality, background: input.background, complexity: input.complexity,
  };
  const headers = new Headers(config.headers);
  let body: RequestInit["body"];
  if (images.length) {
    const form = new FormData() as unknown as {
      append(name: string, value: string | Blob, filename?: string): void;
    };
    for (const [name, value] of Object.entries(fields)) if (value !== undefined) form.append(name, String(value));
    images.forEach((bytes, i) => {
      const { ext, mime } = imageType(bytes);
      form.append(images.length === 1 ? "image" : "image[]", new Blob([new Uint8Array(bytes)], { type: mime }), `reference-${i + 1}.${ext}`);
    });
    body = form as unknown as FormData;
  } else {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(fields);
  }
  const response = await request(endpoint(config.base, images.length ? "/images/edits" : "/images/generations"), {
    method: "POST", headers, body,
  }, signal);
  const payload = await response.json().catch(() => {
    signal.throwIfAborted();
    return undefined;
  });
  if (!response.ok) {
    const message = payload?.error?.message;
    throw new Error(`Images API 返回 HTTP ${response.status}。${typeof message === "string" ? cleanMessage(message, config) : ""}`);
  }
  const sources: ImageSource[] = [];
  for (const item of Array.isArray(payload?.data) ? payload.data : []) {
    if (typeof item?.b64_json === "string") sources.push({ base64: item.b64_json });
    else if (typeof item?.url === "string") sources.push({ url: item.url });
  }
  return { sources, servedModel: typeof payload?.model === "string" ? payload.model : undefined };
}

function imageUrl(value: string, base?: URL) {
  const url = new URL(value, base);
  const unsigned = new URL(url);
  unsigned.search = "";
  apiBase(unsigned.href);
  return url;
}

function outputUrl(value: string, config: ResolvedConnection) {
  const url = imageUrl(value, config.base);
  if (config.kind === "magpie" && url.origin !== config.base.origin) {
    throw new Error("Magpie 返回了与网关不同源的图片链接。");
  }
  return url;
}

export async function generate(config: ResolvedConnection, input: ImageRequest, directory: string, signal: AbortSignal):
  Promise<{ result: ImageResult; images: { file: ImageFile; bytes: Buffer }[] }> {
  const cwd = await realpath(directory);
  const images: Buffer[] = [];
  for (const value of input.references) images.push(await readReference(value, cwd, signal));
  const { model, references, ...fields } = input;
  let requestedModel = model;
  if (config.kind === "magpie" && model && !model.includes("/")) {
    const matches = (await magpieModels(config, signal)).filter(id => id.slice(id.indexOf("/") + 1) === model);
    if (matches.length !== 1) throw new Error(matches.length
      ? `多个提供商发布了 ${model}，请选择完整模型 ID。`
      : `当前 Key 的 Magpie 图片目录里没有 ${model}，请核对模型 ID。`);
    requestedModel = matches[0];
  }
  const result = config.kind === "magpie"
    ? await magpieGenerate(config, { ...fields, model: requestedModel, reference_images: images.length
      ? images.map(bytes => `data:${imageType(bytes).mime};base64,${bytes.toString("base64")}`) : undefined }, signal)
    : await callImages(config, input, images, signal);
  if (!result.sources.length) throw new Error("图片服务没有返回可保存的图片。检查模型与 API 响应格式。");

  const warnings: string[] = [];
  const generated: { file: ImageFile; bytes: Buffer }[] = [];
  if (result.sources.length !== input.n) warnings.push(`请求 ${input.n} 张，服务返回 ${result.sources.length} 张。`);
  if (result.servedModel && requestedModel && result.servedModel !== requestedModel) warnings.push(`服务报告实际使用 ${result.servedModel}。`);
  if (!result.servedModel) warnings.push(requestedModel ? "服务未返回实际模型，文件名使用请求的模型。" : "服务未返回实际模型，文件名标为 unknown-model。");
  for (const [index, source] of result.sources.entries()) {
    try {
      const bytes = "base64" in source ? Buffer.from(source.base64, "base64") : await download(outputUrl(source.url, config), signal);
      if (bytes.length > maxFileBytes) throw new Error("单张图片超过 32 MiB。");
      const { ext, mime, width, height } = imageType(bytes);
      if (!width || !height) throw new Error("无法识别图片的实际尺寸。");
      const id = randomUUID();
      generated.push({ file: { id, name: `image-${id.slice(0, 8)}.${ext}`, mime, width, height }, bytes });
      if (width && height && input.size && input.size !== "auto") {
        const [w, h] = input.size.split(/[:x]/).map(Number);
        const mismatch = input.size.includes(":") ? w * height !== h * width : w !== width || h !== height;
        if (mismatch) warnings.push(`第 ${index + 1} 张实际为 ${width}×${height}，与请求的 ${input.size} 有差异。`);
      }
    } catch (error) {
      warnings.push(`第 ${index + 1} 张读取失败。${cleanMessage((error as Error).message, config)}`);
    }
  }
  if (!generated.length) throw new Error(warnings.join("\n"));
  return { result: { files: generated.map(image => image.file), warnings, requestedModel, servedModel: result.servedModel }, images: generated };
}
