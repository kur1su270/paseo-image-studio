# Paseo Image Studio

Generate and edit images from the Paseo Codex composer. The desktop and web attachment menus open the parameter popover directly. The native mobile attachment picker opens the panel by selecting its launcher item in an existing Codex chat.

## Install

In Paseo 0.22 or later, open **Settings → Plugins**, enable plugins, and add this repository as the plugin source. For a local checkout, install the production dependency with `npm ci --omit=dev --ignore-scripts` before installing the directory as a local plugin.

## Use

1. Type a prompt in a Codex chat and use Paseo's attachment button to add reference images.
2. Open **+ → Generate image** (**生图** in Simplified Chinese). Choose an aspect ratio, resolution, image count, and API source. The model and preset dropdowns focus their search fields when opened. To use a model missing from the catalogue, type its ID and choose the custom model option.
3. Apply the parameters to the draft, then send it with Paseo's send button. With automatic apply enabled, close the parameter panel to apply it.
4. Download individual originals from the image cards in the desktop or web chat.

Paseo stores settings per daemon. Open **Settings → Plugins → Image Studio** to edit the output directory, naming template, API sources, and defaults. Windows drive paths, Unix absolute paths, and `~/` paths resolve on the daemon host. Leaving the path empty uses the daemon's plugin data folder. The default template is `{timestamp}_{model}_{ratio}_{resolution}_{index}.{ext}`. Custom relative templates support up to three subdirectories. For example, `{date}/{model}/{timestamp}_{index}.{ext}` groups images by date and model. `{width}` and `{height}` give exact pixels. `{resolution}` is the tier inferred from the output dimensions.

**Generation wait limit** controls how many seconds Image Studio waits for source checks, generation, and image downloads. The default is 240 seconds. Clear the field to restore the default. Codex, Paseo, and the selected API can each end a call sooner.

The automatic API source reads the active Codex provider configuration and uses Magpie's image MCP when the provider is Magpie. Custom sources accept a Magpie image MCP URL or an OpenAI-compatible Images API base URL over HTTP or HTTPS. Automatic selection checks sources in priority order before generation. Use a manual source selection for a service whose model catalogue is incomplete. A generation request is sent only once. Enter a daemon environment variable name for the key or save a key on the daemon. A locally stored key is bound to its source URL and is stored as plaintext in the daemon's user data directory. Use the daemon environment option if you manage secrets separately.

Desktop and web composer integration depends on the Paseo attachment menu structure. After upgrading Paseo, verify the menu and the draft attachment before using a paid source.

## Development

Run `npm ci` and `npm run typecheck` in the checkout. Paseo bundles the TypeScript entry points when it loads the plugin.
