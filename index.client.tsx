import type { PluginClientContext } from "@getpaseo/plugin/client";
import { ImageMenu, panelSettingsRpc } from "./client/panel";
import { StudioSettingsScreen } from "./client/settings";
import { GeneratedImages } from "./client/result";
import { messages, translateStudio } from "./client/messages";
import { bindImageMenu } from "./client/web";
import { imageResult, imageSource, prepareRpc } from "./shared/image";
import { sourceCatalogRpc } from "./shared/settings";

export default function contribute(client: PluginClientContext) {
  const t = translateStudio(client.i18n);
  const removeMenu = client.addComposerPillItem({ id: "image-menu", title: messages.message("panel"), Component: ImageMenu });
  const removeSource = client.addAttachmentSource({ ...imageSource,
    title: messages.message("attachment"), pickerTitle: messages.message("attachment"), searchPlaceholder: messages.message("menuSearch"),
  });
  const removeSettings = client.addSettingsScreen({ id: "image-studio-settings", title: messages.message("studio"), icon: "Image", Component: StudioSettingsScreen });
  const removeRenderer = client.addTimelineRenderer({ kind: "generated-images", version: 1, schema: imageResult, Component: GeneratedImages });
  const removeMenuBinding = bindImageMenu(`message-input-attachment-menu-item-plugin:paseo-image-studio/${imageSource.id}`,
    {
      t,
      getCatalog: sourceId => client.rpc(sourceCatalogRpc, { sourceId }),
      readSettings: () => client.rpc(panelSettingsRpc.read, {}),
      writeSettings: values => client.rpc(panelSettingsRpc.write, values),
    }, async (sourceId, options) => (await client.rpc(prepareRpc, { sourceId, options })).id);
  return () => { removeMenuBinding(); removeRenderer(); removeSettings(); removeSource(); removeMenu(); };
}
