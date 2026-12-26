# Change Log

## 0.2.0

- Added `ollamaFileAgent.contextLength` (default `8192`) and send it as `options.num_ctx` with every chat request.
- Display the active context window size in the chat header and model tooltip.

## 0.1.0

- Initial release.
- Sends the complete active editor file and a prompt to a configurable Ollama model.
- Streams answers into a Markdown-rendered chat panel with stop, clear, code copy, model selection, and quick prompt input.
