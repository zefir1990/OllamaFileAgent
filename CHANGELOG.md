# Change Log

## Unreleased

- Added the `ollamaFileAgent.useRootAgentsMd` checkbox setting: **Use root AGENTS.md**.
- When enabled, the `AGENTS.md` file in the current project root, if present, is included in the system prompt for Ask and Edit file modes.

## 0.5.0

- Added the `ollamaFileAgent.autoApplyEdits` checkbox setting: **Apply edits to file without confirmation**.
- When enabled, proposed edits in Edit file mode are applied automatically through the same stale-file check, diff-capable lifecycle, and Undo support without requiring **Apply to file**.

## 0.4.0

- Added **Edit file** mode that asks Ollama to rewrite the complete active file from a user prompt.
- Added proposed file edit cards with **Apply to file**, **View diff**, and **Discard** actions.
- Added diff previews using a read-only content provider and `vscode.diff`.
- Added stale-file protection that refuses to apply an edit if the file changed after the proposal.
- Added edit response parsing for `<updated_file>` tags, fenced code blocks, and raw content with line-ending preservation.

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
