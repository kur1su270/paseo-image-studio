import type { PluginClientContext } from "@getpaseo/plugin/client";
import { ImageMenu, panelSettingsRpc } from "./client/panel";
import { StudioSettingsScreen } from "./client/settings";
import { GeneratedImages } from "./client/result";
import { bindImageMenu } from "./client/web";
import { imageResult, imageSearchPlaceholder, imageSource, prepareRpc } from "./shared/image";
import { sourceCatalogRpc } from "./shared/settings";

export default function contribute(client: PluginClientContext) {
  const removeMenu = client.addComposerPillItem({ id: "image-menu", title: "生图参数", Component: ImageMenu });
  const removeSource = client.addAttachmentSource(imageSource);
  const removeSettings = client.addSettingsScreen({ id: "image-studio-settings", title: "图片生成", icon: "Image", Component: StudioSettingsScreen });
  const removeRenderer = client.addTimelineRenderer({ kind: "generated-images", version: 1, schema: imageResult, Component: GeneratedImages });
  const removeMenuBinding = bindImageMenu(`message-input-attachment-menu-item-plugin:paseo-image-studio/${imageSource.id}`,
    imageSearchPlaceholder, {
      getCatalog: sourceId => client.rpc(sourceCatalogRpc, { sourceId }),
      readSettings: () => client.rpc(panelSettingsRpc.read, {}),
      writeSettings: values => client.rpc(panelSettingsRpc.write, values),
    }, async (sourceId, options) => (await client.rpc(prepareRpc, { sourceId, options })).id);
  return () => { removeMenuBinding(); removeRenderer(); removeSettings(); removeSource(); removeMenu(); };
}
