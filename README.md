# Ollama File Agent

Ollama File Agent is a Visual Studio Code extension that sends the entire file you are editing, together with your prompt, to a local Ollama model. Use **Ask** mode to stream answers about the file, or **Edit file** mode to have Ollama propose an updated version of the file that you can review in a diff and apply.

## Features

- Adds an Ollama File Agent icon to the Activity Bar; click it to open the chat view in the left sidebar.
- Sends the complete contents of the active editor file with every prompt, including unsaved changes.
- Uses the model configured in `ollamaFileAgent.model`, the server configured in `ollamaFileAgent.baseUrl`, and the context window configured in `ollamaFileAgent.contextLength`.
- **Ask** mode streams Markdown-rendered answers with labeled code blocks and one-click code copying.
- **Edit file** mode asks Ollama for a complete updated version of the active file and shows it as a proposed edit card.
- Review proposed edits with **Apply to file**, **View diff**, and **Discard**. By default changes are written only when you click Apply, and VS Code Undo can revert them.
- Optional **Apply edits to file without confirmation** checkbox (`ollamaFileAgent.autoApplyEdits`) applies proposed edits automatically as soon as Ollama returns them; VS Code Undo can still revert them.
- Optional **Use root AGENTS.md** checkbox (`ollamaFileAgent.useRootAgentsMd`) includes the `AGENTS.md` file from the current project root, if one exists, in every prompt.
- Refuses to apply a proposed edit if the file changed after the proposal was created, protecting newer edits.
- Lets you stop generation, start a new chat, and keep the last active file attached even while the chat view has focus.
- Lets you pick an installed Ollama model from a quick pick list with **Ollama File Agent: Select Model**.
- Opens a quick prompt input from the editor title bar with **Ollama File Agent: Ask About Active File**.

## Requirements

- Visual Studio Code 1.95 or newer.
- A running [Ollama](https://ollama.com/) server. The default server URL is `http://localhost:11434`.
- At least one installed Ollama model, such as `qwen3.5:2b`:

```powershell
ollama pull qwen3.5:2b
```

## Getting Started

1. Open a file in the editor.
2. Open the chat view in one of these ways:
   - Click the **Ollama File Agent** icon in the Activity Bar on the left.
   - Run **Ollama File Agent: Open Chat** from the Command Palette to reveal the sidebar chat view and focus the prompt input.
   - Click the chat icon in the editor title bar to run **Ollama File Agent: Ask About Active File**.
   - Run **Ollama File Agent: Ask About Active File** from the Command Palette and type a prompt.
3. Choose **Ask** or **Edit file** above the prompt box, type a prompt, and press `Enter` (use `Shift+Enter` for a new line).

The chat header shows the file that will be sent and the model that will answer. The entire file is read again each time you send a prompt, so edits and unsaved changes are included.

## Editing the Current File

1. Open the file you want to change and open the chat view.
2. Select **Edit file** above the prompt box.
3. Describe the change you want, for example `Fix add so it returns the sum of left and right`, and press `Enter`.
4. Ollama returns a proposed edit for the file captured when you sent the prompt. The chat shows a **Proposed file edit** card.
5. Use **View diff** to compare the current file with the proposed version.
6. Click **Apply to file** to replace the file contents with the proposed version, or **Discard** to leave the file untouched. If **Apply edits to file without confirmation** is enabled in settings, the proposal is applied automatically instead and the card shows that it was applied.

Applying an edit uses a VS Code workspace edit, so the file becomes dirty and the change can be reverted with Undo in the editor. The extension does not save the file automatically.

If the file changes after the proposal was created, applying the edit fails with a stale-edit error and the card offers Dismiss. Send the prompt again to generate a fresh proposal from the current file contents. Starting a new chat or clearing the conversation discards all pending proposals without changing files.

The model is instructed to return the complete updated file inside `<updated_file>` tags. The parser also accepts a Markdown code fence or raw file content as a fallback, and preserves the original line endings and trailing newline style. Always review the diff before applying.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `ollamaFileAgent.model` | `qwen3.5:2b` | Ollama model used to answer prompts. |
| `ollamaFileAgent.baseUrl` | `http://localhost:11434` | Base URL of the Ollama server. If no protocol is provided, `http://` is used. |
| `ollamaFileAgent.contextLength` | `8192` | Context window size in tokens sent to Ollama as `options.num_ctx`. Minimum `512`. |
| `ollamaFileAgent.autoApplyEdits` | `false` | **Apply edits to file without confirmation.** When enabled, proposed edits in Edit file mode are applied automatically instead of waiting for **Apply to file**. |
| `ollamaFileAgent.useRootAgentsMd` | `false` | **Use root AGENTS.md.** When enabled, the `AGENTS.md` file in the current project root, if present, is included in every prompt. |

Run **Ollama File Agent: Select Model** to query the models installed on your Ollama server and save your choice to the extension configuration. You can also edit the settings from the Settings UI or open them with the sliders button in the chat header. In the Settings UI, `ollamaFileAgent.autoApplyEdits` is shown as the **Apply edits to file without confirmation** checkbox and `ollamaFileAgent.useRootAgentsMd` is shown as the **Use root AGENTS.md** checkbox.

### Context Window

Every chat request sends `options.num_ctx` set to `ollamaFileAgent.contextLength`, overriding the Ollama server's default context length for requests from this extension. The active header shows the model and its current context size.

If Ollama reports that the prompt is longer than the available context length, increase `ollamaFileAgent.contextLength`, for example to `16384` or `32768`. Larger context windows use more RAM or GPU memory and can slow down generation. The value cannot exceed the maximum context length supported by the selected model.

## Commands

| Command | Description |
| --- | --- |
| **Ollama File Agent: Open Chat** | Reveals the sidebar chat view and focuses the prompt input. |
| **Ollama File Agent: Ask About Active File** | Reveals the sidebar chat view and asks for a prompt in a quick input box. |
| **Ollama File Agent: Select Model** | Lists the models installed on the configured Ollama server and updates `ollamaFileAgent.model`. |

**Ask About Active File** always sends an Ask prompt. Use **Edit file** in the chat view to propose file changes.

## How It Works

For each prompt, the extension builds a chat request for Ollama's `/api/chat` endpoint with:

- A system message instructing the model either to answer from the supplied file in Markdown (**Ask**) or to rewrite the complete file inside `<updated_file>` tags (**Edit file**). When **Use root AGENTS.md** is enabled and the current project root contains `AGENTS.md`, its contents are appended to the system message as project instructions.
- A user message containing the active file's name, path, language, complete text, and your prompt.

The request uses `stream: true` and includes `options.num_ctx` from `ollamaFileAgent.contextLength`. In Ask mode, the returned newline-delimited JSON chunks are displayed in the chat view as they arrive. In Edit file mode, the streamed response is accumulated and parsed into a proposed file edit instead of being shown raw. Connection failures, missing models, HTTP errors, context length errors, malformed responses, and invalid edit responses are shown directly in the chat view.

If you hide or close and reopen the chat view, the current conversation and any proposed edit cards are restored in memory while the extension stays active. Starting a new chat clears them.

## Privacy

The extension talks only to the Ollama server you configure. The active file and your prompt are sent to that server. Nothing is sent to any other service by this extension.

## Development

```powershell
npm install
npm run compile
npm test
npm run package
code --install-extension .\ollama-file-agent-0.5.0.vsix
```

Press `F5` in Visual Studio Code to launch an Extension Development Host with this extension loaded.

Project conventions and architecture notes for AI coding agents are documented in [AGENTS.md](AGENTS.md).

The source is organized into:

- `src/chat` - prompt construction, edit response parsing, Ollama service, and conversation controller.
- `src/ollama` - streaming HTTP client for the Ollama API.
- `src/config` - extension settings.
- `src/vscode` - active file tracking, sidebar chat view provider, file edit application and diff previews, webview HTML, and model selection.
- `src/webview` - message protocol shared with the webview script.
- `media` - Activity Bar icon, chat view stylesheet, and browser script.
- `src/test` - unit tests for the core behavior.
