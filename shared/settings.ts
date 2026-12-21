import { defineRpc, defineSettings } from "@getpaseo/plugin";
import { z } from "zod";
import { imageOptions } from "./image";

export const autoSource = "codex-auto";
export const defaultTemplate = "{timestamp}_{model}_{ratio}_{resolution}_{index}.{ext}";
export const defaultGenerationTimeoutSeconds = 240;
// Node's timers accept at most 2,147,483,647 milliseconds.
const maxGenerationTimeoutSeconds = Math.floor(2_147_483_647 / 1000);
export const templateTokens = ["timestamp", "date", "model", "ratio", "resolution", "width", "height", "index", "ext"];

export function validPathPiece(value: string) {
  return Boolean(value) && !/^[. ]|[. ]$|[<>:"/\\|?*\x00-\x1f]|^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(value);
}

export function validTemplate(value: string) {
  const parts = value.split(/[\\/]/);
  return parts.length <= 4 && parts.every((part, index) => {
    const example = part.replace(/\{([a-z]+)\}/g, (token, key: string) => templateTokens.includes(key) ? "value" : token);
    return validPathPiece(example) && !/[{}]/.test(example) && (index === parts.length - 1 || !part.includes("{ext}"));
  });
}

const sourceId = z.union([z.literal(autoSource), z.string().uuid()]);
export const sourceSelection = z.union([z.literal("auto"), sourceId]).default("auto");
export const sourceSchema = z.object({
  id: sourceId,
  label: z.string().trim().min(1).max(80),
  enabled: z.boolean(),
  kind: z.enum(["current", "magpie", "images"]),
  baseUrl: z.string().trim().max(2048).default(""),
  keyEnv: z.string().trim().max(100).regex(/^(?:[A-Za-z_][A-Za-z_0-9]*)?$/).default(""),
  defaultModel: z.string().trim().max(240).default(""),
}).refine(source => (source.id === autoSource) === (source.kind === "current"), "自动发现是内置来源。");

export const discoveredSource: z.output<typeof sourceSchema> = {
  id: autoSource, label: "自动发现 Codex / Magpie", enabled: true, kind: "current", baseUrl: "", keyEnv: "", defaultModel: "",
};
export const presetSchema = z.object({
  id: z.string().uuid(), label: z.string().trim().min(1).max(60), sourceId: sourceSelection, options: imageOptions,
});

export const studioSchema = z.object({
  directory: z.string().trim().max(2048).default(""),
  filenameTemplate: z.string().trim().min(1).max(240).refine(validTemplate, "命名规则须为相对路径，最多 3 层子文件夹，并使用支持的变量。").default(defaultTemplate),
  generationTimeoutSeconds: z.int({ error: "生图等待上限须为正整数秒。" })
    .min(1, "生图等待上限至少为 1 秒。")
    .max(maxGenerationTimeoutSeconds, "生图等待上限超出了系统计时器的范围。")
    .default(defaultGenerationTimeoutSeconds),
  sources: z.array(sourceSchema).max(32).default([discoveredSource]).refine(sources =>
    sources.some(source => source.id === autoSource) && new Set(sources.map(source => source.id)).size === sources.length,
  "来源列表须保留一个自动发现项，且 ID 不重复。"),
  defaults: imageOptions.default({ n: 1 }),
  defaultSourceId: sourceSelection,
  autoApplyOnClose: z.boolean().default(false),
  presets: z.array(presetSchema).max(40).default([]),
  defaultPresetId: z.string().uuid().nullable().default(null),
});

export const studioSettings = defineSettings({ id: "image-studio", scope: "host", version: 1, schema: studioSchema });
export type StudioSettings = z.output<typeof studioSchema>;
export type ApiSource = z.output<typeof sourceSchema>;
export type SourceSelection = z.output<typeof sourceSelection>;
export type Preset = z.output<typeof presetSchema>;

export function activeSource(settings: StudioSettings, id: SourceSelection): SourceSelection {
  return settings.sources.some(source => source.enabled && source.id === id) ? id : "auto";
}

export function initialImageParameters(settings: StudioSettings) {
  const preset = settings.presets.find(item => item.id === settings.defaultPresetId);
  return { options: preset?.options ?? settings.defaults, sourceId: activeSource(settings, preset?.sourceId ?? settings.defaultSourceId) };
}

export const settingsInfoRpc = defineRpc({ name: "image.settings-info", input: z.object({}), output: z.object({
  defaultDirectory: z.string(), keySourceIds: z.array(z.string()), platform: z.string(),
}) });
export const validateSettingsRpc = defineRpc({ name: "image.settings-validate", input: studioSchema, output: z.object({}) });
export const keyRpc = defineRpc({ name: "image.source-key", input: z.object({ id: z.string().uuid(), value: z.string().trim().max(4096) }),
  output: z.object({ present: z.boolean() }) });
export const sourceCatalogRpc = defineRpc({ name: "image.source-catalog", input: z.object({ sourceId: sourceSelection }),
  output: z.object({ models: z.array(z.string()), status: z.string(), catalogStatus: z.enum(["magpie", "unlisted", "images"]).optional() }) });

// IDs identify UI rows. The server generates separate opaque IDs for requests and stored originals.
export function newSettingsId() {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, digit => {
    const nibble = Math.floor(Math.random() * 16);
    return (digit === "x" ? nibble : (nibble & 3) | 8).toString(16);
  });
}
