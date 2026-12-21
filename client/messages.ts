import { defineTranslations, type PluginI18n } from "@getpaseo/plugin/client";

export const messages = defineTranslations({ resources: {
  en: {
    studio: "Image Studio",
    attachment: "Generate image",
    panel: "Image generation",
    close: "Close image generation panel",
    menuSearch: "Search image parameters",
    source: "API source",
    auto: "Auto",
    discovery: "Discover Codex / Magpie",
    preset: "Preset",
    selectedPreset: "Choose a preset",
    defaultPreset: "{{name}} (default)",
    searchPresets: "Search presets",
    emptyPresets: "No saved presets",
    noMatchingPresets: "No matching presets",
    model: "Image model",
    defaultModel: "Use source's default model",
    searchModels: "Search or enter a model ID",
    noMatchingModels: "No matching models",
    customModel: "Use model ID {{id}}",
    loadModels: "Load models",
    loadingModels: "Loading models…",
    modelStatus: {
      magpie: "Connected to Magpie image MCP",
      unlisted: "Model catalogue unavailable. Enter a model ID.",
      images: "Model catalogue loaded",
    },
    format: { ratio: "Aspect ratio", resolution: "Resolution", count: "Images", advanced: "Advanced options", hideAdvanced: "Hide advanced options",
      dimensions: "Custom size", sizeExample: "Custom ratio or pixels (e.g. 5:4 or 1536x2048)", quality: "Quality",
      background: "Background", complexity: "Detail complexity" },
    presetActions: { name: "Preset name", newName: "New preset name", save: "Save as preset", makeDefault: "Set as default",
      clearDefault: "Clear default", remove: "Remove preset" },
    draft: { apply: "Add parameters to draft", applying: "Adding to draft…", applyOnClose: "Parameters are added to the draft on close", saving: "Saving…" },
  },
  "zh-CN": {
    studio: "图片生成",
    attachment: "生图",
    panel: "生图参数",
    close: "关闭生图参数",
    menuSearch: "搜索：生图参数",
    source: "API 来源",
    auto: "自动",
    discovery: "自动发现 Codex / Magpie",
    preset: "预设",
    selectedPreset: "选择预设",
    defaultPreset: "{{name}}（默认）",
    searchPresets: "搜索预设",
    emptyPresets: "暂无预设",
    noMatchingPresets: "没有匹配的预设",
    model: "图片模型",
    defaultModel: "使用来源默认模型",
    searchModels: "搜索或输入模型 ID",
    noMatchingModels: "没有匹配的模型",
    customModel: "使用模型 ID：{{id}}",
    loadModels: "读取模型",
    loadingModels: "读取中…",
    modelStatus: {
      magpie: "已连接 Magpie 图片 MCP",
      unlisted: "该接口未公开模型目录，请填写模型 ID",
      images: "已读取图像模型目录，也可手动填写模型 ID",
    },
    format: { ratio: "比例", resolution: "分辨率", count: "张数", advanced: "高级参数", hideAdvanced: "收起高级参数",
      dimensions: "自定义尺寸", sizeExample: "自定义比例或像素（如 5:4、1536x2048）", quality: "质量",
      background: "背景", complexity: "细节复杂度" },
    presetActions: { name: "预设名称", newName: "新预设名称", save: "保存新预设", makeDefault: "设为默认预设",
      clearDefault: "取消默认预设", remove: "移除所选预设" },
    draft: { apply: "将参数添加到草稿", applying: "正在添加…", applyOnClose: "关闭时将参数添加到草稿", saving: "正在保存…" },
  },
} });

export type StudioTranslate = ReturnType<typeof import("@getpaseo/plugin/client").useTranslation<typeof messages.resources.en>>["t"];

export function translateStudio(i18n: PluginI18n): StudioTranslate {
  const translate = i18n.t.bind(i18n, messages) as StudioTranslate;
  return translate;
}
