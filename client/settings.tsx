import { useEffect, useRef, useState } from "react";
import { PanResponder, Pressable, Switch, Text, TextInput, View } from "react-native";
import { useRpc, useSettings, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { ScrollView } from "@getpaseo/plugin/client/ui";
import { activeSource, defaultGenerationTimeoutSeconds, defaultTemplate, keyRpc, newSettingsId, settingsInfoRpc, studioSchema, studioSettings, templateTokens, validateSettingsRpc, type ApiSource, type StudioSettings } from "../shared/settings";
import { Choices, type PanelTheme } from "./panel";

export function StudioSettingsScreen({ theme, layout }: PluginSurfaceProps) {
  const store = useSettings(studioSettings);
  const infoRpc = useRpc(settingsInfoRpc);
  const validate = useRpc(validateSettingsRpc);
  const writeKey = useRpc(keyRpc);
  const [draft, setDraft] = useState<StudioSettings>();
  const [revision, setRevision] = useState("");
  const [info, setInfo] = useState<{ defaultDirectory: string; keySourceIds: string[]; platform: string }>();
  const [secretEdits, setSecretEdits] = useState<Record<string, string>>({});
  const [expandedSource, setExpandedSource] = useState<string>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [nText, setNText] = useState("1");
  const [timeoutText, setTimeoutText] = useState(String(defaultGenerationTimeoutSeconds));
  const rows = useRef<Record<string, { y: number; height: number }>>({});
  const colors = theme.colors;

  useEffect(() => { void infoRpc({}).then(setInfo, (error: Error) => setMessage(error.message)); }, [infoRpc]);
  useEffect(() => {
    if (store.status !== "ready" || dirty) return;
    setDraft(store.values);
    setNText(String(store.values.defaults.n));
    setTimeoutText(String(store.values.generationTimeoutSeconds));
    setRevision(store.revision);
  }, [store.status, store.status === "ready" ? store.revision : undefined, dirty]);

  function change(update: (current: StudioSettings) => StudioSettings) {
    setDirty(true);
    setMessage("");
    setDraft(current => current && update(current));
  }

  const patch = (values: Partial<StudioSettings>) => change(current => ({ ...current, ...values }));
  const editSource = (id: string, values: Partial<ApiSource>) => change(current => ({
    ...current, sources: current.sources.map(source => source.id === id ? { ...source, ...values } : source),
  }));
  const editDefault = (key: keyof StudioSettings["defaults"], value: string) => change(current => ({
    ...current, defaults: { ...current.defaults, [key]: value || undefined },
  }));

  async function save() {
    if (!draft || busy) return;
    const seconds = timeoutText.trim();
    if (seconds && !/^\d+$/.test(seconds)) {
      setMessage("生图等待上限须为正整数秒。");
      return;
    }
    const parsed = studioSchema.safeParse({ ...draft, generationTimeoutSeconds: seconds ? Number(seconds) : undefined });
    if (!parsed.success) { setMessage(parsed.error.issues[0].message); return; }
    if (parsed.data.sources.some(source => source.kind !== "current" && !source.baseUrl)) {
      setMessage("请为自定义来源填写 API Base URL。");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const values = JSON.parse(JSON.stringify(parsed.data));
      await validate(values);
      if (!await store.save(values, revision)) return;
      try {
        const currentIds = new Set(parsed.data.sources.map(source => source.id));
        for (const id of info?.keySourceIds ?? []) {
          if (!currentIds.has(id)) await writeKey({ id, value: "" });
        }
        for (const [id, value] of Object.entries(secretEdits)) {
          if (currentIds.has(id)) await writeKey({ id, value });
        }
        setSecretEdits({});
        setMessage("设置已保存。");
      } catch (error) {
        setMessage(`设置已保存。API Key 写入失败。${(error as Error).message}`);
      }
      setDirty(false);
      void infoRpc({}).then(setInfo, () => undefined);
    } catch (error) {
      setMessage((error as Error).message);
    } finally { setBusy(false); }
  }

  function reorder(id: string, delta: number, pixels = false) {
    change(current => {
      const from = current.sources.findIndex(source => source.id === id);
      const startRow = rows.current[id];
      let to = from + delta;
      if (pixels && startRow) {
        const y = startRow.y + startRow.height / 2 + delta;
        const found = current.sources.findIndex(source => {
          const row = rows.current[source.id];
          return row && y < row.y + row.height;
        });
        to = found < 0 ? current.sources.length - 1 : found;
      }
      if (from < 0 || to < 0 || to >= current.sources.length || to === from) return current;
      const sources = [...current.sources];
      sources.splice(to, 0, sources.splice(from, 1)[0]);
      return { ...current, sources };
    });
  }

  const text = (value: string, muted = false) => <Text style={{ color: muted ? colors.foregroundMuted : colors.foreground }}>{value}</Text>;
  const title = (value: string) => <Text style={{ color: colors.foreground, fontSize: theme.fontSize?.lg ?? 18, fontWeight: "700" }}>{value}</Text>;
  const button = (label: string, action: () => void, disabled = false) => <Pressable accessibilityRole="button" accessibilityLabel={label}
    onPress={action} disabled={disabled || busy} style={{ backgroundColor: colors.surface2, padding: 8, borderRadius: 6, opacity: disabled ? 0.5 : 1 }}>{text(label)}</Pressable>;
  const field = (label: string, value: string, onChangeText: (value: string) => void, placeholder = "",
    options: { secret?: boolean; numeric?: boolean } = {}) => <View style={{ gap: 4 }}>
    {text(label)}
    <TextInput accessibilityLabel={label} value={value} onChangeText={onChangeText} placeholder={placeholder} secureTextEntry={options.secret}
      inputMode={options.numeric ? "numeric" : undefined}
      autoCapitalize="none" autoCorrect={false} editable={!busy} placeholderTextColor={colors.foregroundMuted}
      style={{ color: colors.foreground, borderWidth: 1, borderColor: colors.border, borderRadius: 7, padding: 8, backgroundColor: colors.surface0 }} />
  </View>;
  if (!draft) return <View style={{ padding: 16, backgroundColor: colors.surface0 }}>{text(store.status === "invalid" || store.status === "error" ? store.error : "正在读取设置…")}</View>;

  const sources = draft.sources.filter(source => source.enabled);
  const selection = ["auto" as const, ...sources.map(source => source.id)];
  const card = { gap: 10, backgroundColor: colors.surface1, borderRadius: 10, borderWidth: 1, borderColor: colors.border, padding: 12 };
  return <ScrollView style={{ flex: 1, backgroundColor: colors.surface0 }} contentContainerStyle={{ padding: layout.compact ? 12 : 20, gap: 14 }} keyboardShouldPersistTaps="handled">
    <View style={card}>
      {title("图片保存")}
      {field("保存目录", draft.directory, directory => patch({ directory }), info?.defaultDirectory ?? "Daemon 默认目录")}
      {text(`路径以 Paseo daemon 主机为准（${info?.platform ?? "…"}）。留空使用默认路径。也支持 ~/。`, true)}
      {field("图片命名规则", draft.filenameTemplate, filenameTemplate => patch({ filenameTemplate }), defaultTemplate)}
      {text(`最多 3 层子文件夹，例如 {date}/{model}/{timestamp}_{index}.{ext}。变量 ${templateTokens.map(token => `{${token}}`).join("、")}。`, true)}
      {button("恢复默认命名规则", () => patch({ filenameTemplate: defaultTemplate }))}
    </View>
    <View style={card}>
      {field("生图等待上限（秒）", timeoutText, value => {
        setTimeoutText(value);
        setDirty(true);
        setMessage("");
      }, String(defaultGenerationTimeoutSeconds), { numeric: true })}
      {text(`留空恢复默认 ${defaultGenerationTimeoutSeconds} 秒。此时限包含来源检查、生成和下载。Codex 或 API 服务可能更早结束等待。`, true)}
    </View>
    <View style={card}>
      {title("API 来源")}
      {text("自动模式按列表顺序检查已启用的来源。拖动排序手柄可调整优先级。", true)}
      <View style={{ gap: 7 }}>
        {draft.sources.map((source, index) => <View key={source.id} onLayout={event => { rows.current[source.id] = event.nativeEvent.layout; }}
          style={{ gap: 8, borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <DragHandle theme={colors} onMove={delta => reorder(source.id, delta, true)} />
            <Pressable accessibilityRole="button" accessibilityLabel={`编辑 ${source.label}`} onPress={() => setExpandedSource(expandedSource === source.id ? undefined : source.id)} style={{ flexGrow: 1 }}>{text(source.label)}</Pressable>
            <Switch accessibilityLabel={`启用 ${source.label}`} value={source.enabled} onValueChange={enabled => editSource(source.id, { enabled })} disabled={busy} />
            {button("↑", () => reorder(source.id, -1), index === 0)}
            {button("↓", () => reorder(source.id, 1), index === draft.sources.length - 1)}
          </View>
          {expandedSource === source.id && <>
            {source.kind === "current" ? text("从 daemon 上的 Codex 配置发现当前 API。检测到 Magpie 时，使用图片 MCP。", true) : <>
              {field("名称", source.label, label => editSource(source.id, { label }))}
              <Choices theme={colors} label="接口类型" options={["images", "magpie"] as const} value={source.kind}
                format={value => value === "images" ? "兼容 Images API" : "Magpie 图片 MCP"} onChange={kind => editSource(source.id, { kind })} />
              {field("API Base URL", source.baseUrl, baseUrl => editSource(source.id, { baseUrl }), "https://example.com/v1")}
              {field("Key 环境变量名", source.keyEnv, keyEnv => editSource(source.id, { keyEnv }), "IMAGE_SERVICE_KEY")}
              {field("API Key", secretEdits[source.id] ?? "", value => {
                setDirty(true);
                setSecretEdits(current => ({ ...current, [source.id]: value }));
              }, info?.keySourceIds.includes(source.id) ? "已保存，输入可替换" : "可选，保存在 daemon 本机", { secret: true })}
              {button("清除已保存 Key", () => { setDirty(true); setSecretEdits(current => ({ ...current, [source.id]: "" })); })}
              {button("从列表移除", () => change(current => ({ ...current, sources: current.sources.filter(item => item.id !== source.id),
                defaultSourceId: current.defaultSourceId === source.id ? "auto" : current.defaultSourceId,
                presets: current.presets.map(preset => preset.sourceId === source.id ? { ...preset, sourceId: "auto" } : preset),
              })))}
            </>}
            {field("来源默认模型", source.defaultModel, defaultModel => editSource(source.id, { defaultModel }), "可选")}
          </>}
        </View>)}
      </View>
      {button("添加 API 来源", () => {
        const id = newSettingsId();
        change(current => ({ ...current, sources: [...current.sources, { id, label: "自定义来源", kind: "images", enabled: true,
          baseUrl: "", keyEnv: "", defaultModel: "" }] }));
        setExpandedSource(id);
      }, draft.sources.length >= 32)}
    </View>
    <View style={card}>
      {title("默认生图参数")}
      <Choices theme={colors} label="默认来源" options={selection} value={activeSource(draft, draft.defaultSourceId)} onChange={defaultSourceId => patch({ defaultSourceId })}
        format={id => id === "auto" ? "自动" : sources.find(source => source.id === id)?.label ?? id} />
      {field("模型 ID", draft.defaults.model ?? "", value => editDefault("model", value), "留空使用来源默认模型")}
      {field("比例或尺寸", draft.defaults.size ?? "", value => editDefault("size", value), "3:4 或 1536x2048")}
      {field("张数", nText, raw => { setNText(raw); change(current => ({ ...current, defaults: { ...current.defaults, n: Number(raw) } })); })}
      <Choices theme={colors} label="分辨率" options={["auto", "1K", "2K", "4K"] as const} value={draft.defaults.resolution ?? "auto"} onChange={value => editDefault("resolution", value)} />
      <Choices theme={colors} label="质量" options={["auto", "low", "medium", "high", "xhigh", "max"] as const} value={draft.defaults.quality ?? "auto"} onChange={value => editDefault("quality", value)} />
      <Choices theme={colors} label="背景" options={["auto", "opaque", "transparent"] as const} value={draft.defaults.background ?? "auto"} onChange={value => editDefault("background", value)} />
      <Choices theme={colors} label="细节复杂度" options={["", "low", "medium", "high"] as const} value={draft.defaults.complexity ?? ""} onChange={value => editDefault("complexity", value)} format={value => value || "自动"} />
      <Choices theme={colors} label="默认预设" options={["", ...draft.presets.map(item => item.id)]} value={draft.defaultPresetId ?? ""}
        format={id => id ? draft.presets.find(preset => preset.id === id)?.label ?? id : "未指定"} onChange={id => patch({ defaultPresetId: id || null })} />
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
        {text("关闭面板时自动添加到草稿")}
        <Switch accessibilityLabel="关闭面板时自动添加到草稿" value={draft.autoApplyOnClose} disabled={busy}
          onValueChange={autoApplyOnClose => patch({ autoApplyOnClose })} />
      </View>
    </View>
    {store.saveError && text(store.saveError, true)}
    {!!message && <Text accessibilityLiveRegion="polite" style={{ color: colors.foreground }}>{message}</Text>}
    {button(busy ? "正在保存…" : "保存设置", () => void save(), !dirty)}
  </ScrollView>;
}

function DragHandle({ theme, onMove }: { theme: PanelTheme; onMove(delta: number): void }) {
  const current = useRef(onMove);
  current.current = onMove;
  const [dragging, setDragging] = useState(false);
  const responder = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: () => setDragging(true),
    onPanResponderTerminate: () => setDragging(false),
    onPanResponderRelease: (_, gesture) => {
      setDragging(false);
      if (Math.abs(gesture.dy) > 5) current.current(gesture.dy);
    },
  })).current;
  return <View {...responder.panHandlers} accessibilityLabel="拖动调整 API 优先级" style={{ padding: 8, opacity: dragging ? 0.55 : 1 }}>
    <Text style={{ color: theme.foreground }}>⠿</Text>
  </View>;
}
