import { defineAttachmentSource, defineRpc, PluginAttachmentSearchPayloadSchema } from "@getpaseo/plugin";
import { z } from "zod";

export const imageRequest = z.object({
  prompt: z.string().trim().min(1, "请输入提示词").max(32_000),
  model: z.string().trim().min(1).max(240).optional(),
  size: z.string().trim().regex(/^(?:auto|[1-9]\d{0,4}(?:x|:)[1-9]\d{0,4})$/,
    "尺寸应为 auto、宽x高（如 1536x2048）或比例（如 3:4）").optional(),
  resolution: z.enum(["auto", "1K", "2K", "4K"]).optional(),
  n: z.number().int().min(1).max(4).default(1),
  quality: z.enum(["auto", "low", "medium", "high", "xhigh", "max"]).optional(),
  background: z.enum(["auto", "opaque", "transparent"]).optional(),
  complexity: z.enum(["low", "medium", "high"]).optional(),
  references: z.array(z.string().trim().min(1).max(2048)).max(8).default([]),
});

export const connection = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("current") }),
  z.object({
    kind: z.enum(["images", "magpie"]),
    baseUrl: z.string().trim().max(2048),
    apiKey: z.string().trim().max(4096).optional(),
  }),
]);

const id = z.string().uuid();
const imageFile = z.object({ id, name: z.string(), mime: z.string(), width: z.number().optional(), height: z.number().optional() });
export const imageResult = z.object({
  files: z.array(imageFile),
  requestedModel: z.string().optional(),
  servedModel: z.string().optional(),
  warnings: z.array(z.string()),
});

export const catalogRpc = defineRpc({
  name: "image.catalog",
  input: connection,
  output: z.object({ models: z.array(z.string()), status: z.string() }),
});

export const imageOptions = imageRequest.omit({ prompt: true, references: true });
export const prepareRpc = defineRpc({
  name: "image.prepare",
  input: z.object({ agentId: z.string().min(1).optional(), connection: connection.optional(), sourceId: z.string().max(50).optional(), options: imageOptions }),
  output: z.object({ id }),
});
export type ImageOptions = z.output<typeof imageOptions>;

export const bytesRpc = defineRpc({
  name: "image.bytes",
  input: z.object({ id: id.optional(), name: z.string().min(1).max(255) }),
  output: z.instanceof(Uint8Array),
});

export const imageMenuRpc = defineRpc({ name: "image.presets", input: z.object({ query: z.string() }),
  output: PluginAttachmentSearchPayloadSchema });
export const imageSourceTitle = "生图";
export const imageSearchPlaceholder = "搜索：生图参数";
export const imageSource = defineAttachmentSource({
  id: "image-generation", title: imageSourceTitle, icon: "Image", pickerTitle: imageSourceTitle,
  searchPlaceholder: imageSearchPlaceholder, search: imageMenuRpc,
});

export const imageMenuItem = {
  id: "open-image-parameters", identifier: imageSourceTitle, title: "打开完整生图参数",
  subtitle: "模型、比例、分辨率、张数和接口",
  resourceType: "image-parameters-menu", url: "https://paseo.sh/docs/plugins.md",
  text: "用户只打开了生图参数界面。忽略此菜单项。",
};

export function imageAttachment(identifier: string, title: string, instruction: string) {
  return {
    id: identifier, identifier: imageSourceTitle, title, resourceType: "image-generation",
    url: "https://paseo.sh/docs/plugins.md",
    text: `用户已选择生图。请调用 paseo_generate_image 一次并传入 useCurrentMessage=true。${instruction} 工具会读取本轮原始聊天文字和参考图。等待工具结果并告知用户。`,
  };
}

export type ImageRequest = z.output<typeof imageRequest>;
export type Connection = z.output<typeof connection>;
export type ImageResult = z.output<typeof imageResult>;
export type ImageFile = z.output<typeof imageFile>;
