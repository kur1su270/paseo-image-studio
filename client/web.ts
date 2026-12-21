/// <reference lib="dom" />

import { AppRegistry, Platform } from "react-native";
import { ImagePanel, type ImagePanelProps, type PanelTheme } from "./panel";
import { imageSourceTitle } from "../shared/image";

const attachButton = '[data-testid="message-input-attach-button"]';
const inputRoot = '[data-testid="message-input-root"]';
const appKey = "PaseoImageParameters";
const floatingPanel = '[data-paseo-image-panel], body > [role="dialog"][aria-label="生图参数"], body > div[style="display: contents;"] > [role="dialog"][aria-label="生图参数"]';

const registry = AppRegistry as unknown as {
  runApplication(key: string, options: { rootTag: HTMLElement; initialProps: ImagePanelProps }): void;
  unmountApplicationComponentAtRootTag(root: HTMLElement): void;
};

function unmountPanel(node: HTMLElement) {
  node.hidden = true;
  node.style.display = "none";
  try {
    registry.unmountApplicationComponentAtRootTag(node);
  } catch (error) {
    console.warn("Could not unmount the Paseo image parameters panel", error);
  } finally {
    node.remove();
  }
}

function waitFor<T>(read: () => T | undefined, signal: AbortSignal, timeout = 8000): Promise<T> {
  return new Promise((resolve, reject) => {
    const observer = new MutationObserver(check);
    const timer = setTimeout(() => finish(new Error("Paseo 附件选择器响应超时。")), timeout);
    function finish(error?: Error, value?: T) {
      observer.disconnect();
      clearTimeout(timer);
      signal.removeEventListener("abort", canceled);
      if (error) reject(error);
      else resolve(value as T);
    }
    function canceled() { finish(new Error("生图面板已关闭。")); }
    function check() {
      const value = read();
      if (value !== undefined) finish(undefined, value);
    }
    observer.observe(document.body, { childList: true, subtree: true, attributes: true });
    signal.addEventListener("abort", canceled, { once: true });
    if (signal.aborted) canceled();
    else check();
  });
}

type Prepare = (connection: Parameters<ImagePanelProps["apply"]>[0], options: Parameters<ImagePanelProps["apply"]>[1]) => Promise<string>;

function clearImageAttachments(input: HTMLElement, sourceTitle: string) {
  for (const title of new Set([imageSourceTitle, sourceTitle])) {
    for (const verb of ["移除", "Remove"]) {
      const label = `${verb} ${title} ${imageSourceTitle}`;
      input.querySelectorAll<HTMLElement>(`[aria-label="${CSS.escape(label)}"]`).forEach(button => button.click());
    }
  }
}

function mountImagePanel(anchor: HTMLElement, theme: PanelTheme, props: Omit<ImagePanelProps, "theme">,
  onClose: () => void) {
  const input = anchor.closest<HTMLElement>(inputRoot) ?? anchor;
  const node = document.createElement("div");
  node.setAttribute("data-paseo-image-panel", "true");
  node.setAttribute("role", "dialog");
  node.setAttribute("aria-label", props.t("panel"));
  Object.assign(node.style, { position: "fixed", zIndex: "1100", overflow: "hidden", boxShadow: "0 8px 24px #0003",
    backgroundColor: theme.surface1, border: `1px solid ${theme.border}`, borderRadius: "8px", display: "flex", flexDirection: "column" });
  document.body.append(node);
  let requestClose: ((reason?: "escape") => void) | undefined;
  registry.runApplication(appKey, { rootTag: node, initialProps: { ...props, theme, onClose: () => close(),
    registerClose: callback => { requestClose = callback; } } });

  function position() {
    const rect = input.getBoundingClientRect();
    if (!input.isConnected || !rect.width || !rect.height) { close(); return; }
    const width = Math.min(420, window.innerWidth - 16);
    Object.assign(node.style, {
      left: `${Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))}px`,
      bottom: `${window.innerHeight - rect.top + 8}px`,
      width: `${width}px`, maxHeight: `${Math.max(0, Math.min(440, rect.top - 16))}px`,
    });
  }
  function pointerDown(event: PointerEvent) {
    if (event.target instanceof Node && !node.contains(event.target) && !anchor.contains(event.target) && !props.isApplying?.()) {
      (requestClose ?? close)();
    }
  }
  function keyDown(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.isComposing || props.isApplying?.()) return;
    event.preventDefault();
    event.stopPropagation();
    if (requestClose) requestClose("escape");
    else close();
  }
  const monitor = new ResizeObserver(position);
  monitor.observe(input);
  window.addEventListener("resize", position);
  document.addEventListener("scroll", position, true);
  document.addEventListener("pointerdown", pointerDown, true);
  document.addEventListener("keydown", keyDown, true);
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    monitor.disconnect();
    window.removeEventListener("resize", position);
    document.removeEventListener("scroll", position, true);
    document.removeEventListener("pointerdown", pointerDown, true);
    document.removeEventListener("keydown", keyDown, true);
    try { onClose(); } finally { unmountPanel(node); }
  }
  position();
  return close;
}

export function bindImageMenu(menuRowId: string, props: Pick<ImagePanelProps, "t" | "getCatalog" | "readSettings" | "writeSettings">, prepare: Prepare) {
  if (Platform.OS !== "web") return () => {};
  document.querySelectorAll<HTMLElement>(floatingPanel).forEach(unmountPanel);
  AppRegistry.registerComponent(appKey, () => ImagePanel);
  const rowSelector = `[data-testid="${menuRowId}"]`;
  let anchor: HTMLElement | undefined;
  let close: (() => void) | undefined;
  let applying = false;

  function findSearch() {
    return Array.from(document.querySelectorAll<HTMLInputElement>('input[role="combobox"]'))
      .find(input => input.placeholder === props.t("menuSearch") && input.getClientRects().length);
  }
  async function applyAttachment(trigger: HTMLElement, id: string, signal: AbortSignal) {
    if (!trigger.isConnected || !trigger.getClientRects().length) throw new Error("当前草稿已关闭。");
    applying = true;
    let surface: HTMLElement | null | undefined;
    let previous = "";
    let search: HTMLInputElement | undefined;
    try {
      if (trigger.getAttribute("aria-expanded") !== "true") trigger.click();
      const row = await waitFor(() => document.querySelector<HTMLElement>(rowSelector) ?? undefined, signal);
      row.click();
      search = await waitFor(findSearch, signal);
      surface = search.closest<HTMLElement>('[data-menu-surface="true"]');
      if (surface) { previous = surface.style.opacity; surface.style.opacity = "0"; }
      const marker = `image-params-${id}`;
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      if (!setValue) throw new Error("Paseo 附件输入框无法搜索参数。");
      setValue.call(search, marker);
      search.dispatchEvent(new Event("input", { bubbles: true }));
      const option = await waitFor(() => {
        const listId = search?.getAttribute("aria-controls");
        const list = listId ? document.getElementById(listId) : undefined;
        return Array.from(list?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])
          .find(item => item.textContent?.includes(marker));
      }, signal);
      option.click();
    } finally {
      if (surface) surface.style.opacity = previous;
      if (search?.isConnected) search.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      applying = false;
    }
  }

  function onMenuClick(event: MouseEvent) {
    if (applying || !(event.target instanceof Element)) return;
    const target = event.target;
    const hit = target.closest<HTMLElement>(attachButton);
    if (hit) { anchor = hit; return; }
    const row = target.closest<HTMLElement>(rowSelector);
    if (!row) return;
    const expanded = Array.from(document.querySelectorAll<HTMLElement>(attachButton)).find(button =>
      button.getAttribute("aria-expanded") === "true" && button.getClientRects().length);
    const trigger = expanded ?? anchor;
    if (!trigger?.isConnected) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    close?.();
    const input = trigger.closest<HTMLElement>(inputRoot) ?? trigger;
    const inputStyle = getComputedStyle(input);
    const menuStyle = getComputedStyle(row.closest<HTMLElement>('[data-menu-surface="true"]') ?? input);
    const surface1 = menuStyle.backgroundColor === "rgba(0, 0, 0, 0)" ? inputStyle.backgroundColor : menuStyle.backgroundColor;
    const [r, g, b] = (surface1.match(/[\d.]+/g) ?? []).map(Number);
    const dark = Number.isFinite(r + g + b) ? 0.2126 * r + 0.7152 * g + 0.0722 * b < 150
      : window.matchMedia("(prefers-color-scheme: dark)").matches;
    const theme = dark
      ? { foreground: "#f3f4f6", foregroundMuted: "#b7becb", surface1, border: "#4b5563" }
      : { foreground: "#20242c", foregroundMuted: "#555f70", surface1, border: "#cbd1da" };
    trigger.click();
    const controller = new AbortController();
    const dismiss = mountImagePanel(trigger, theme, {
      ...props,
      isApplying: () => applying,
      async apply(sourceId, options) {
        const id = await prepare(sourceId, options);
        if (controller.signal.aborted || !trigger.isConnected || !trigger.getClientRects().length) throw new Error("当前草稿已关闭。");
        clearImageAttachments(input, props.t("attachment"));
        await applyAttachment(trigger, id, controller.signal);
        dismiss();
      },
    }, () => { close = undefined; controller.abort(); });
    if (!controller.signal.aborted) close = dismiss;
  }

  document.addEventListener("click", onMenuClick, true);
  return () => { document.removeEventListener("click", onMenuClick, true); close?.(); };
}

export function imageUrl(bytes: Uint8Array, mime: string) {
  return URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mime }));
}

export function downloadImage(url: string, name: string) {
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
}

export function releaseImageUrl(url: string) {
  URL.revokeObjectURL(url);
}
