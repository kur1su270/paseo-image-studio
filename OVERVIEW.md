# Image Studio

Image Studio generates and edits images from the Paseo Codex composer. Open the attachment menu, choose Image Studio, set the options, and send the message with Paseo's usual send button. Images attached to the same message serve as references. The finished images appear in the conversation and can be downloaded individually.

In Paseo's plugin settings, choose where the daemon saves originals and how it names them. A blank path uses the daemon's local plugin data directory. The default naming template uses the timestamp, model, actual aspect ratio, resolution tier, and image number. A custom template can create up to three levels of folders. Changing the save directory leaves earlier previews linked to their original files.

The API source list supports Codex/Magpie discovery, custom Magpie image MCP servers, and OpenAI-compatible Images APIs. Enable sources and drag them into priority order. Automatic selection checks the enabled catalogues in order and picks an eligible source before sending the generation request. The composer lets you override that selection, save multiple presets, and choose or clear the default preset. The settings screen also controls whether closing the parameter panel applies its options to the draft.

The plugin reads the daemon user's Codex provider configuration when discovery is enabled. It sends the prompt and reference images to the selected service. It can read custom credentials from the daemon's environment or store them in a local file under the daemon's plugin data directory. The settings UI omits stored key values. The plugin needs write access to the chosen output directory and network access to the selected API.
