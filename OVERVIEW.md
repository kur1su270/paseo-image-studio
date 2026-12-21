# Image Studio

Image Studio generates and edits images from the Paseo Codex composer. Open the attachment menu, choose Generate image, set the options, and send the message with Paseo's usual send button. Images attached to the same message serve as references. The finished images appear in the conversation and can be downloaded individually on desktop and web.

In Paseo's plugin settings, choose where the daemon saves originals and how it names them. A blank path uses the daemon's local plugin data directory. The default naming template uses the timestamp, model, actual aspect ratio, resolution tier, and image number. A custom template can create up to three levels of folders. Changing the save directory leaves earlier previews linked to their original files.

Image Studio requires Paseo 0.22 or later and a Codex chat. The daemon needs npm for dependency setup, access to a Magpie image MCP server or an OpenAI-compatible Images API, and write access to the chosen output directory. Generation account and key requirements depend on the API source.

Enable Codex/Magpie discovery or configure custom sources and drag them into priority order. The panel supports manual source selection, searchable model and preset menus, and an optional default preset. Closing the panel can apply its settings to the draft. The plugin's generation wait limit defaults to 240 seconds and can be changed per daemon. The provider's tool and API timeouts can end a request sooner.

Discovery reads the daemon user's Codex provider configuration. Image Studio checks the enabled model catalogues in priority order and sends the prompt and reference images to the selected service. The daemon reads custom keys from its environment or stores them in a local plaintext file under its plugin data directory. Stored originals support previews after the provider's temporary image links expire.
