import { useEffect, useState } from "react";
import { Image, Pressable, Text, View } from "react-native";
import { useRpc, type PluginTimelineItemProps } from "@getpaseo/plugin/client";
import { bytesRpc, type ImageFile, type ImageResult } from "../shared/image";
import { downloadImage, imageUrl, releaseImageUrl } from "./web";

type Host = Pick<PluginTimelineItemProps, "theme" | "layout">;

function ImagePreview({ file, theme, layout }: Host & { file: ImageFile }) {
  const getBytes = useRpc(bytesRpc);
  const [preview, setPreview] = useState<string>();
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const web = layout.platform === "web";
  useEffect(() => {
    let disposed = false;
    let url: string | undefined;
    getBytes({ id: file.id, name: file.name }).then(bytes => {
      if (disposed) return;
      if (web) {
        url = imageUrl(bytes, file.mime);
        setPreview(url);
        return;
      }
      const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
      const encoded: string[] = [];
      for (let offset = 0; offset < bytes.length; offset += 3) {
        const a = bytes[offset], b = bytes[offset + 1] ?? 0, c = bytes[offset + 2] ?? 0;
        encoded.push(alphabet[a >> 2] + alphabet[((a & 3) << 4) | (b >> 4)] +
          (offset + 1 < bytes.length ? alphabet[((b & 15) << 2) | (c >> 6)] : "=") +
          (offset + 2 < bytes.length ? alphabet[c & 63] : "="));
      }
      setPreview(`data:${file.mime};base64,${encoded.join("")}`);
    }).catch((err: Error) => { if (!disposed) setError(err.message); });
    return () => { disposed = true; if (url) releaseImageUrl(url); };
  }, [file.id, file.name, file.mime, getBytes, web, reload]);

  const { foreground, foregroundMuted, surface1 } = theme.colors;
  if (error) return <View style={{ gap: 5 }}>
    <Text style={{ color: foregroundMuted }}>{file.name}</Text>
    <Text style={{ color: foregroundMuted }}>{error}</Text>
    <Pressable accessibilityRole="button" onPress={() => {
      setError("");
      setReload(value => value + 1);
    }} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, backgroundColor: surface1 }}>
      <Text style={{ color: foreground }}>重新载入</Text>
    </Pressable>
  </View>;
  if (!preview) return <Text style={{ color: foregroundMuted }}>正在加载图片…</Text>;
  const aspect = file.width && file.height ? file.width / file.height : 1;
  return <View style={{ gap: 6, alignItems: "flex-start" }}>
    <Image accessibilityLabel={file.name} source={{ uri: preview }} resizeMode="contain"
      style={{ width: "100%", maxWidth: 520, height: Math.min(470, 360 / aspect), borderRadius: 8 }} />
    {web && <Pressable accessibilityRole="button" onPress={() => downloadImage(preview, file.name)}
      style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, backgroundColor: surface1 }}>
      <Text style={{ color: foreground }}>下载{file.width && file.height ? ` · ${file.width}×${file.height}` : ""}</Text>
    </Pressable>}
  </View>;
}

export function GeneratedImages({ item, theme, layout }: PluginTimelineItemProps<ImageResult>) {
  const { files, servedModel, requestedModel, warnings } = item.data;
  return <View style={{ gap: 9, paddingVertical: 8 }}>
    <Text style={{ color: theme.colors.foregroundMuted }}>{[servedModel ?? requestedModel, `${files.length} 张`].filter(Boolean).join(" · ")}</Text>
    {files.map(file => <ImagePreview key={file.id} file={file} theme={theme} layout={layout} />)}
    {warnings.map(warning => <Text key={warning} style={{ color: theme.colors.foregroundMuted }}>{warning}</Text>)}
  </View>;
}
