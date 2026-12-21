import { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { useComposers, useRpc, useTranslation, type PluginComposer, type PluginComposerPillItemProps, type PluginComposerPillPopoverProps } from "@getpaseo/plugin/client";
import { settingsRpc } from "@getpaseo/plugin";
import { ScrollView } from "@getpaseo/plugin/client/ui";
import { imageAttachment, imageMenuItem, imageOptions, imageSource, prepareRpc, type ImageOptions, type ImageRequest } from "../shared/image";
import { activeSource, autoSource, initialImageParameters, newSettingsId, sourceCatalogRpc, studioSchema, studioSettings, type SourceSelection, type StudioSettings } from "../shared/settings";
import { messages, type StudioTranslate } from "./messages";

export const panelSettingsRpc = settingsRpc(studioSettings.id);
export async function decodeSettings(snapshot: Awaited<ReturnType<ImagePanelProps["readSettings"]>>) {
  if (snapshot.status !== "ready") throw new Error(snapshot.error);
  return { values: studioSchema.parse(snapshot.values), revision: snapshot.revision };
}

const ratios = ["", "1:1", "3:4", "4:3", "2:3", "3:2", "9:16", "16:9"] as const;
const resolutions = ["auto", "1K", "2K", "4K"] as const;
const qualities = ["auto", "low", "medium", "high", "xhigh", "max"] as const;
const backgrounds = ["auto", "opaque", "transparent"] as const;
const complexities = ["low", "medium", "high"] as const;
const counts = [1, 2, 3, 4] as const;
export type PanelTheme = Pick<PluginComposerPillPopoverProps["theme"]["colors"], "foreground" | "foregroundMuted" | "surface1" | "border">;

export function Choices<T extends string | number>({ theme, label, options, value, onChange, format }: {
  theme: PanelTheme; label: string; options: readonly T[]; value?: T; onChange: (value: T) => void;
  format?: (value: T) => string;
}) {
  return (
    <View style={{ gap: 5 }}>
      <Text style={{ color: theme.foregroundMuted, fontSize: 12 }}>{label}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 5 }}>
        {options.map(option => {
          const selected = option === value;
          return (
            <Pressable key={option} onPress={() => onChange(option)} accessibilityRole="button"
              accessibilityState={{ selected }} style={{ borderWidth: 1, borderColor: selected ? theme.foreground : "transparent",
                borderRadius: 7, paddingHorizontal: 9, paddingVertical: 5, backgroundColor: theme.surface1 }}>
              <Text style={{ color: theme.foreground, fontSize: 12 }}>{format?.(option) ?? option}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

type DropdownOption = { value: string; label: string };

function SearchDropdown({ theme, label, placeholder, options, value, open, onToggle, onSelect, searchLabel, emptyText, custom }: {
  theme: PanelTheme;
  label: string;
  placeholder: string;
  options: readonly DropdownOption[];
  value: string;
  open: boolean;
  onToggle(): void;
  onSelect(value: string): void;
  searchLabel: string;
  emptyText: string;
  custom?(query: string): DropdownOption | undefined;
}) {
  const [query, setQuery] = useState("");
  const match = query.trim().toLowerCase();
  const results = options.filter(option => option.label.toLowerCase().includes(match));
  const customOption = custom?.(query.trim());
  const selected = options.find(option => option.value === value)?.label ?? (value || placeholder);
  const { foreground, foregroundMuted, border, surface1 } = theme;

  function select(option: DropdownOption) {
    setQuery("");
    onSelect(option.value);
  }

  function optionRow(option: DropdownOption) {
    const isSelected = option.value === value;
    return <Pressable key={option.value} accessibilityRole="button" accessibilityLabel={option.label} accessibilityState={{ selected: isSelected }}
      onPress={() => select(option)} style={{ paddingHorizontal: 9, paddingVertical: 7, flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Text style={{ color: foreground, flex: 1, fontSize: 13, fontWeight: isSelected ? "600" : "400" }}>{option.label}</Text>
      {isSelected && <Text accessible={false} style={{ color: foreground }}>✓</Text>}
    </Pressable>;
  }

  return <View style={{ gap: 5 }}>
    <Text style={{ color: foregroundMuted, fontSize: 12 }}>{label}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}：${selected}`} accessibilityState={{ expanded: open }}
      onPress={() => { setQuery(""); onToggle(); }} style={{ flexDirection: "row", alignItems: "center", gap: 8,
        paddingHorizontal: 9, paddingVertical: 7, backgroundColor: surface1, borderWidth: 1, borderColor: border, borderRadius: 7 }}>
      <Text numberOfLines={1} style={{ flex: 1, color: foreground, fontSize: 13 }}>{selected}</Text>
      <Text accessible={false} style={{ color: foregroundMuted }}>{open ? "▴" : "▾"}</Text>
    </Pressable>
    {open && <View style={{ backgroundColor: surface1, borderWidth: 1, borderColor: border, borderRadius: 7 }}>
      <TextInput autoFocus accessibilityLabel={searchLabel} placeholder={searchLabel} value={query} onChangeText={setQuery}
        autoCapitalize="none" autoCorrect={false} maxLength={240} placeholderTextColor={foregroundMuted}
        style={{ color: foreground, borderBottomWidth: 1, borderColor: border, paddingHorizontal: 9, paddingVertical: 7, fontSize: 13 }}
        onSubmitEditing={() => {
          const option = results.find(item => item.label.toLowerCase() === match) ?? results[0] ?? customOption;
          if (option) select(option);
        }} />
      <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={{ maxHeight: 136 }}>
        {results.map(optionRow)}
        {customOption && optionRow(customOption)}
        {!results.length && !customOption && <Text style={{ color: foregroundMuted, padding: 9, fontSize: 13 }}>{emptyText}</Text>}
      </ScrollView>
    </View>}
  </View>;
}

function useImageLauncher(composer: PluginComposer | undefined, open: () => void) {
  const handled = useRef(false);
  const openRef = useRef(open);
  openRef.current = open;
  const launch = composer?.attachments.find(({ sourceId, item }) =>
    sourceId === imageSource.id && item.id === imageMenuItem.id);
  useEffect(() => {
    if (!launch || !composer) {
      handled.current = false;
      return;
    }
    if (handled.current) return;
    handled.current = true;
    composer.removeAttachment({ sourceId: launch.sourceId, itemId: launch.item.id });
    openRef.current();
  }, [composer, launch]);
}

export function ImageMenu({ agentId, openPopover }: PluginComposerPillItemProps) {
  const [composer] = useComposers({ agentId });
  useImageLauncher(composer, () => openPopover(ExistingImagePanel));
  return null;
}

function ExistingImagePanel({ agentId, theme, close }: PluginComposerPillPopoverProps) {
  const [composer] = useComposers({ agentId });
  const getCatalog = useRpc(sourceCatalogRpc);
  const prepare = useRpc(prepareRpc);
  const readSettings = useRpc(panelSettingsRpc.read);
  const writeSettings = useRpc(panelSettingsRpc.write);
  const { t } = useTranslation(messages);
  return <ImagePanel theme={theme.colors} t={t} getCatalog={sourceId => getCatalog({ sourceId })} readSettings={readSettings}
    writeSettings={writeSettings} canApply={!!composer} onClose={close} apply={async (sourceId, options) => {
    if (!composer) return;
    const { id } = await prepare({ agentId, sourceId, options });
    const title = [options.model || "默认模型", options.size, options.resolution, `${options.n} 张`].filter(Boolean).join(" · ");
    for (const attachment of composer.attachments) {
      if (attachment.sourceId === imageSource.id) composer.removeAttachment({ sourceId: imageSource.id, itemId: attachment.item.id });
    }
    composer.addAttachment({ sourceId: imageSource.id, item: imageAttachment(id, title, `传入 presetId=${JSON.stringify(id)}。`) });
    close();
    void composer.focus().catch(() => undefined);
  }} />;
}

export type ImagePanelProps = {
  theme: PanelTheme;
  t: StudioTranslate;
  getCatalog(sourceId: SourceSelection): Promise<import("@getpaseo/plugin").RpcOutput<typeof sourceCatalogRpc>>;
  readSettings(input: {}): Promise<import("@getpaseo/plugin").RpcOutput<typeof panelSettingsRpc.read>>;
  writeSettings(input: import("@getpaseo/plugin").RpcInput<typeof panelSettingsRpc.write>): Promise<import("@getpaseo/plugin").RpcOutput<typeof panelSettingsRpc.write>>;
  apply(sourceId: SourceSelection, options: ImageOptions): Promise<void>;
  canApply?: boolean;
  onClose?(): void;
  registerClose?(close: ((reason?: "escape") => void) | undefined): void;
  isApplying?(): boolean;
};

export function ImagePanel({ theme, t, getCatalog, readSettings, writeSettings, apply, canApply = true, onClose, registerClose }: ImagePanelProps) {
  const [route, setRoute] = useState<SourceSelection>("auto");
  const [settings, setSettings] = useState<Awaited<ReturnType<typeof decodeSettings>>>();
  const [selectedPreset, setSelectedPreset] = useState("");
  const [presetName, setPresetName] = useState("");
  const [model, setModel] = useState("");
  const [ratio, setRatio] = useState<typeof ratios[number]>("");
  const [resolution, setResolution] = useState<ImageRequest["resolution"]>();
  const [dimensions, setDimensions] = useState("");
  const [n, setN] = useState<typeof counts[number]>(1);
  const [quality, setQuality] = useState<ImageRequest["quality"]>();
  const [background, setBackground] = useState<ImageRequest["background"]>();
  const [complexity, setComplexity] = useState<ImageRequest["complexity"]>();
  const [advanced, setAdvanced] = useState(false);
  const [dropdown, setDropdown] = useState<"presets" | "models">();
  const [catalog, setCatalog] = useState<Awaited<ReturnType<ImagePanelProps["getCatalog"]>>>();
  const [catalogError, setCatalogError] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const catalogRequest = useRef(0);
  const submitted = useRef(false);

  function loadParameters(sourceId: SourceSelection, options: ImageOptions) {
    setRoute(sourceId);
    setModel(options.model ?? "");
    const standard = ratios.find(value => value === options.size);
    setRatio(standard ?? "");
    setDimensions(standard ? "" : options.size ?? "");
    setResolution(options.resolution);
    setN(options.n as typeof counts[number]);
    setQuality(options.quality);
    setBackground(options.background);
    setComplexity(options.complexity);
    void refreshCatalog(sourceId);
  }

  async function refreshCatalog(value: SourceSelection) {
    const sequence = ++catalogRequest.current;
    setLoading(true);
    setCatalog(undefined);
    setCatalogError("");
    try {
      const data = await getCatalog(value);
      if (sequence === catalogRequest.current) setCatalog(data);
    } catch (err) {
      if (sequence === catalogRequest.current) setCatalogError((err as Error).message);
    } finally {
      if (sequence === catalogRequest.current) setLoading(false);
    }
  }

  const load = useRef({ readSettings, loadParameters });
  load.current = { readSettings, loadParameters };
  useEffect(() => {
    let active = true;
    void load.current.readSettings({}).then(decodeSettings).then(snapshot => {
      if (!active) return;
      setSettings(snapshot);
      setSelectedPreset(snapshot.values.defaultPresetId ?? "");
      const { sourceId, options } = initialImageParameters(snapshot.values);
      load.current.loadParameters(sourceId, options);
    }).catch((error: Error) => { if (active) setError(error.message); });
    return () => { active = false; catalogRequest.current++; };
  }, []);

  function parameters() {
    return imageOptions.parse({ model: model.trim() || undefined, size: dimensions.trim() || ratio || undefined,
      resolution: dimensions.includes("x") ? undefined : resolution, n, quality, background, complexity });
  }

  async function updatePresets(update: (current: StudioSettings) => StudioSettings, nextSelection = selectedPreset) {
    if (submitted.current) return;
    setError("");
    submitted.current = true;
    setBusy(true);
    try {
      const snapshot = await decodeSettings(await readSettings({}));
      const next = studioSchema.parse(update(snapshot.values));
      const saved = await writeSettings({ revision: snapshot.revision, values: JSON.parse(JSON.stringify(next)) });
      if (saved.status !== "saved") throw new Error(saved.error);
      setSettings({ values: studioSchema.parse(saved.values), revision: saved.revision });
      setSelectedPreset(nextSelection);
    } catch (error) { setError(error instanceof Error ? error.message : String(error)); }
    finally { submitted.current = false; setBusy(false); }
  }

  async function run() {
    if (submitted.current || !canApply || !settings) return;
    setError("");
    submitted.current = true;
    setBusy(true);
    try {
      await apply(route, parameters());
    } catch (err) {
      setError((err as Error).message);
    } finally {
      submitted.current = false;
      setBusy(false);
    }
  }

  function requestClose(reason?: "escape") {
    if (reason === "escape" && dropdown) {
      setDropdown(undefined);
      return;
    }
    if (settings?.values.autoApplyOnClose && canApply) void run();
    else onClose?.();
  }

  const closeRef = useRef(requestClose);
  closeRef.current = requestClose;
  useEffect(() => {
    registerClose?.(reason => closeRef.current(reason));
    return () => registerClose?.(undefined);
  }, [registerClose]);

  const { foreground, foregroundMuted, surface1 } = theme;
  const fieldStyle = { color: foreground, backgroundColor: surface1, borderRadius: 7, paddingHorizontal: 9, paddingVertical: 7, fontSize: 13 };
  const presets = settings?.values.presets ?? [];
  const sources = (settings?.values.sources ?? []).filter(item => item.enabled);
  const showAuto = (value: string) => value === "" || value === "auto" ? t("auto") : value;
  const presetOptions = presets.map(item => ({ value: item.id,
    label: item.id === settings?.values.defaultPresetId ? t("defaultPreset", { name: item.label }) : item.label }));
  const sourceDefault = t("defaultModel");
  const modelOptions = [{ value: "", label: sourceDefault }, ...(catalog?.models ?? []).map(id => ({ value: id, label: id }))];
  const catalogStatus = catalog?.catalogStatus ? t(`modelStatus.${catalog.catalogStatus}`) : catalog?.status ?? catalogError;
  function action(label: string, onPress: () => void, disabled = false) {
    return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
      style={{ backgroundColor: surface1, padding: 8, borderRadius: 7, opacity: disabled ? 0.55 : 1 }}>
      <Text style={{ color: foreground, fontWeight: "600" }}>{label}</Text>
    </Pressable>;
  }

  return (
    <View style={{ flexShrink: 1, minHeight: 0 }}>
      {onClose && <View style={{ paddingHorizontal: 12, paddingVertical: 5, borderBottomWidth: 1, borderColor: theme.border,
        flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text style={{ color: foreground, fontWeight: "600" }}>{t("panel")}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={t("close")} onPress={() => requestClose()} style={{ padding: 6 }}>
          <Text style={{ color: foreground, fontSize: 20 }}>×</Text>
        </Pressable>
      </View>}
      <ScrollView style={{ maxHeight: 590, flexShrink: 1 }} keyboardShouldPersistTaps="always" contentContainerStyle={{ padding: 12, gap: 10 }}>
      <Choices theme={theme} label={t("source")} options={["auto", ...sources.map(item => item.id)]} value={route}
        format={value => value === autoSource ? t("discovery") : sources.find(item => item.id === value)?.label ?? showAuto(value)}
        onChange={value => {
          if (value === route) return;
          setRoute(value);
          setDropdown(undefined);
          void refreshCatalog(value);
        }} />
      <SearchDropdown theme={theme} label={t("preset")} options={presetOptions} value={selectedPreset} placeholder={t("selectedPreset")}
        searchLabel={t("searchPresets")} emptyText={t(presets.length ? "noMatchingPresets" : "emptyPresets")} open={dropdown === "presets"}
        onToggle={() => setDropdown(current => current === "presets" ? undefined : "presets")}
        onSelect={id => {
          const preset = presets.find(item => item.id === id);
          if (!preset || !settings) return;
          setDropdown(undefined);
          setSelectedPreset(id);
          loadParameters(activeSource(settings.values, preset.sourceId), preset.options);
        }} />
      <SearchDropdown theme={theme} label={t("model")} options={modelOptions} value={model} placeholder={sourceDefault}
        searchLabel={t("searchModels")} emptyText={t("noMatchingModels")} open={dropdown === "models"}
        onToggle={() => setDropdown(current => current === "models" ? undefined : "models")}
        onSelect={id => { setModel(id); setDropdown(undefined); }}
        custom={query => query && !modelOptions.some(option => option.value.toLowerCase() === query.toLowerCase() || option.label === query)
          ? { value: query, label: t("customModel", { id: query }) } : undefined} />
      <View style={{ gap: 5, flexDirection: "row", flexWrap: "wrap", alignItems: "center" }}>
        {action(t(loading ? "loadingModels" : "loadModels"), () => void refreshCatalog(route), loading)}
        {!!catalogStatus && <Text style={{ color: foregroundMuted, fontSize: 12 }}>{catalogStatus}</Text>}
      </View>
      <Choices theme={theme} label={t("format.ratio")} options={ratios} value={ratio} format={showAuto}
        onChange={value => { setRatio(value); setDimensions(""); }} />
      <Choices theme={theme} label={t("format.resolution")} options={resolutions} value={resolution ?? "auto"}
        onChange={value => { setResolution(value === "auto" ? undefined : value); setDimensions(""); }} format={showAuto} />
      <Choices theme={theme} label={t("format.count")} options={counts} value={n} onChange={setN} />
      {action(t(advanced ? "format.hideAdvanced" : "format.advanced"), () => setAdvanced(!advanced))}
      {advanced && <>
        <TextInput accessibilityLabel={t("format.dimensions")} value={dimensions} onChangeText={setDimensions} autoCapitalize="none"
          placeholder={t("format.sizeExample")} placeholderTextColor={foregroundMuted} style={fieldStyle} />
        <Choices theme={theme} label={t("format.quality")} options={qualities} value={quality ?? "auto"} format={showAuto}
          onChange={value => setQuality(value === "auto" ? undefined : value)} />
        <Choices theme={theme} label={t("format.background")} options={backgrounds} value={background ?? "auto"} format={showAuto}
          onChange={value => setBackground(value === "auto" ? undefined : value)} />
        <Choices theme={theme} label={t("format.complexity")} options={complexities} value={complexity}
          onChange={value => setComplexity(value === complexity ? undefined : value)} />
      </>}
      {settings && <View style={{ gap: 6, borderTopWidth: 1, borderColor: theme.border, paddingTop: 8 }}>
        <TextInput accessibilityLabel={t("presetActions.name")} placeholder={t("presetActions.newName")} value={presetName} onChangeText={setPresetName}
          maxLength={60} placeholderTextColor={foregroundMuted} style={fieldStyle} />
        <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
          {action(t("presetActions.save"), () => {
            const id = newSettingsId();
            void updatePresets(current => ({ ...current, presets: [...current.presets,
              { id, label: presetName.trim(), sourceId: activeSource(current, route), options: parameters() }] }), id);
          }, busy || !presetName.trim() || settings.values.presets.length >= 40)}
          {selectedPreset && action(t(settings.values.defaultPresetId === selectedPreset ? "presetActions.clearDefault" : "presetActions.makeDefault"), () => void updatePresets(current => ({
            ...current, defaultPresetId: current.defaultPresetId === selectedPreset ? null : selectedPreset,
          })), busy)}
          {selectedPreset && action(t("presetActions.remove"), () => void updatePresets(current => ({ ...current,
            presets: current.presets.filter(item => item.id !== selectedPreset),
            defaultPresetId: current.defaultPresetId === selectedPreset ? null : current.defaultPresetId,
          }), ""), busy)}
        </View>
      </View>}
      {!!error && <Text accessibilityLiveRegion="polite" selectable style={{ color: foreground }}>{error}</Text>}
      {!onClose && action(t(busy ? "draft.applying" : "draft.apply"), () => void run(), busy || !canApply)}
      </ScrollView>
      {onClose && <View style={{ padding: 8, borderTopWidth: 1, borderColor: theme.border }}>
        {settings?.values.autoApplyOnClose ? <Text style={{ color: foregroundMuted, padding: 5 }}>{t(busy ? "draft.saving" : "draft.applyOnClose")}</Text>
          : action(t(busy ? "draft.applying" : "draft.apply"), () => void run(), busy || !canApply || !settings)}
      </View>}
    </View>
  );
}
