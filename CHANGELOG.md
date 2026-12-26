# Change Log

## 0.3.0

- Added an Ollama File Agent icon to the Activity Bar that opens the chat view in the left sidebar.
- Moved the chat UI from an editor tab into a contributed sidebar webview view.
- **Open Chat** and **Ask About Active File** now reveal and focus the sidebar chat view.

## 0.2.0

- Added `ollamaFileAgent.contextLength` (default `8192`) and send it as `options.num_ctx` with every chat request.
- Display the active context window size in the chat header and model tooltip.

## 0.1.0

- Initial release.
- Sends the complete active editor file and a prompt to a configurable Ollama model.
- Streams answers into a Markdown-rendered chat panel with stop, clear, code copy, model selection, and quick prompt input.
