import { randomUUID } from "node:crypto";
import { defineAgentTool, type PluginServerContext } from "@getpaseo/plugin/server";
import { z } from "zod";
import { bytesRpc, catalogRpc, imageAttachment, imageMenuItem, imageMenuRpc, imageRequest, prepareRpc } from "./shared/image";
import { apiBase, nodeAbort, resolveConnection } from "./server/connection";
import { generate, listModels, persistGeneratedImages, readGeneratedImage } from "./server/images";
import { defaultDirectory, findOriginal, readKeys, resolveSource, saveDirectory, storeKey, storeOriginal } from "./server/settings";
import { initialImageParameters, keyRpc, settingsInfoRpc, sourceCatalogRpc, sourceSelection, studioSettings, validateSettingsRpc } from "./shared/settings";
import { join } from "node:path";

const toolInput = imageRequest.omit({ n: true }).partial({ prompt: true }).extend({
  n: z.number().int().min(1).max(4).optional(),
  useCurrentMessage: z.boolean().optional().describe("Use this turn's original chat draft and native image attachments."),
  presetId: z.string().uuid().optional().describe("One-time settings ID from the image-generation attachment."),
});

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(studioSettings);
  async function readSettings() {
    const state = await settings.read();
    if (state.status !== "ready") throw new Error(state.error);
    return state.values;
  }
  const prepared = new Map<string, { input: z.output<typeof prepareRpc.input>; expires: number }>();
  function prune() {
    for (const [id, entry] of prepared) if (entry.expires <= Date.now()) prepared.delete(id);
  }
  const gc = setInterval(prune, 60_000);
  gc.unref();

  const generateImage = defineAgentTool({
    name: "paseo_generate_image",
    description: "Generate or edit images and show them in this Paseo chat. For a Paseo 生图 attachment pass useCurrentMessage:true, and presetId when given. That reads the original text and native image attachments of the current user message. For other requests, pass a prompt and explicit reference paths as needed.",
    input: toolInput,
    async execute({ useCurrentMessage, presetId, ...options }, { agent, signal, paseo }) {
      prune();
      const handle = paseo.agents.ref(agent.id);
      const preset = presetId ? prepared.get(presetId)?.input : undefined;
      if (presetId && (!preset || (preset.agentId && preset.agentId !== agent.id))) {
        throw new Error("生图参数已过期或已使用，请重新选择。");
      }
      let prompt = options.prompt;
      let references = options.references;
      if (useCurrentMessage || preset) {
        const page = await handle.timeline.refetch({ direction: "tail", limit: 40, projection: "canonical" });
        const turnId = page.agent?.activeTurn?.turnId;
        const latest = page.entries.findLast(entry => entry.item.type === "user_message");
        if (!latest || latest.item.type !== "user_message" || (turnId && latest.turnId && latest.turnId !== turnId)) {
          throw new Error("无法识别本轮用户消息，未发送生图请求。");
        }
        prompt = latest.item.text;
        references = [...new Set([...(latest.item.images ?? []).map(image => image.path), ...(references ?? [])])];
      }
      const configSettings = await readSettings();
      const defaults = initialImageParameters(configSettings);
      const parameters = preset?.options ?? { ...defaults.options,
        ...Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined)) };
      const input = imageRequest.parse({ ...parameters, prompt, references });
      const directory = await saveDirectory(configSettings);
      const { generationTimeoutSeconds } = configSettings;
      const deadline = nodeAbort.timeout(generationTimeoutSeconds * 1000);
      const requestSignal = nodeAbort.any([signal, deadline]);
      const timedOut = () => deadline.aborted && requestSignal.reason === deadline.reason;
      const timeoutMessage = `生图等待超过 ${generationTimeoutSeconds} 秒。`;
      let generated: Awaited<ReturnType<typeof generate>>;
      try {
        const resolved = preset?.connection ? { connection: await resolveConnection(preset.connection), model: input.model }
          : await resolveSource(configSettings, sourceSelection.parse(preset?.sourceId ?? defaults.sourceId), input.model, requestSignal);
        requestSignal.throwIfAborted();
        if (presetId && !prepared.delete(presetId)) throw new Error("这组生图参数已使用。");
        generated = await generate(resolved.connection, { ...input, model: resolved.model }, agent.cwd, requestSignal);
      } catch (error) {
        if (!timedOut()) throw error;
        console.warn(timeoutMessage);
        const detail = error instanceof Error && error !== requestSignal.reason ? ` ${error.message}` : "";
        throw new Error(timeoutMessage + detail, { cause: error });
      }
      const { result, images } = generated;
      if (timedOut() && images.length < input.n) result.warnings.push(timeoutMessage);
      const saved = await persistGeneratedImages(images, result.servedModel ?? result.requestedModel, directory, configSettings.filenameTemplate);
      for (const [index, image] of images.entries()) {
        await storeOriginal(image.file.id, { root: saved.root, path: saved.paths[index], name: image.file.name });
      }
      await handle.timeline.append({ type: "plugin", id: randomUUID(), kind: "generated-images", version: 1, data: result });
      return { text: [`已在当前聊天显示 ${result.files.length} 张图片。`, ...result.warnings].join("\n"), structuredContent: result };
    },
  });

  server.handle(catalogRpc, async connection =>
    listModels(await resolveConnection(connection), nodeAbort.timeout(15_000)));
  server.handle(settingsInfoRpc, async () => ({ defaultDirectory: await defaultDirectory(), platform: process.platform, keySourceIds: Object.keys(await readKeys()) }));
  server.handle(validateSettingsRpc, async values => {
    await saveDirectory(values);
    for (const source of values.sources) {
      if (source.kind !== "current") apiBase(source.baseUrl);
    }
    return {};
  });
  server.handle(keyRpc, async ({ id, value }) => {
    if (!value) {
      await storeKey(id);
      return { present: false };
    }
    const source = (await readSettings()).sources.find(item => item.id === id);
    if (!source || source.kind === "current") throw new Error("请先保存自定义 API 来源。");
    apiBase(source.baseUrl);
    await storeKey(id, { base: source.baseUrl, value });
    return { present: true };
  });
  server.handle(sourceCatalogRpc, async ({ sourceId }) => {
    const selected = await resolveSource(await readSettings(), sourceId);
    const result = selected.catalog ?? await listModels(selected.connection, nodeAbort.timeout(12_000));
    return { ...result, status: `${selected.source.label} · ${result.status}` };
  });
  server.handle(imageMenuRpc, ({ query }) => {
    const prefix = "image-params-";
    if (!query.startsWith(prefix)) return { items: [imageMenuItem] };
    prune();
    const id = query.slice(prefix.length);
    const preset = prepared.get(id)?.input;
    if (!preset) return { items: [] };
    const { model, size, resolution, n } = preset.options;
    const title = [model || "默认模型", size, resolution, `${n} 张`].filter(Boolean).join(" · ");
    return { items: [{ ...imageAttachment(id, title, `传入 presetId=${JSON.stringify(id)}。`), subtitle: query }] };
  });
  server.handle(prepareRpc, input => {
    if (input.sourceId !== undefined) sourceSelection.parse(input.sourceId);
    prune();
    const id = randomUUID();
    prepared.set(id, { input, expires: Date.now() + 60 * 60 * 1000 });
    return { id };
  });
  server.handle(bytesRpc, async ({ id, name }) => {
    try {
      const original = id ? await findOriginal(id) : undefined;
      if (original && original.name === name) return await readGeneratedImage(original.path, original.root);
      if (/^image-[0-9a-f]{8}\.(png|jpg|webp)$/i.test(name)) {
        throw new Error("这张历史图片生成于磁盘保存功能启用前，临时缓存已失效。");
      }
      if (!/^\d{14}_[^<>:"/\\|?*\x00-\x1f]+_\d+-\d+_(?:1K|2K|4K)_\d+\.(?:png|jpg|webp)$/i.test(name)) {
        throw new Error("找不到这张图片的保存记录。");
      }
      const legacyRoot = await defaultDirectory();
      return await readGeneratedImage(join(legacyRoot, name), legacyRoot);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      throw new Error("找不到这张原图。请检查生成图片目录中的文件是否已移动或删除。");
    }
  });

  const remove = server.addHook("agent.open.before", async ({ request }) => {
    if (request.provider !== "codex" || !request.capabilities.tools) return;
    return { ...request, tools: [...request.tools, generateImage] };
  });
  return () => { remove(); clearInterval(gc); };
}
