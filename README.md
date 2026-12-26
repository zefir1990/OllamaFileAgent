# Ollama File Agent

Ollama File Agent is a Visual Studio Code extension that sends the entire file you are editing, together with your prompt, to a local Ollama model. The answer streams into an Ollama File Agent chat view in the left sidebar.

## Features

- Adds an Ollama File Agent icon to the Activity Bar; click it to open the chat view in the left sidebar.
- Sends the complete contents of the active editor file with every prompt, including unsaved changes.
- Uses the model configured in `ollamaFileAgent.model`, the server configured in `ollamaFileAgent.baseUrl`, and the context window configured in `ollamaFileAgent.contextLength`.
- Streams answers into a Markdown-rendered chat view with labeled code blocks and one-click code copying.
- Lets you stop an answer in progress, start a new chat, and keep the last active file attached even while the chat view has focus.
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
3. Type a prompt in the chat view and press `Enter` (use `Shift+Enter` for a new line).

The chat header shows the file that will be sent and the model that will answer. The entire file is read again each time you send a prompt, so edits and unsaved changes are included.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `ollamaFileAgent.model` | `qwen3.5:2b` | Ollama model used to answer prompts. |
| `ollamaFileAgent.baseUrl` | `http://localhost:11434` | Base URL of the Ollama server. If no protocol is provided, `http://` is used. |
| `ollamaFileAgent.contextLength` | `8192` | Context window size in tokens sent to Ollama as `options.num_ctx`. Minimum `512`. |

Run **Ollama File Agent: Select Model** to query the models installed on your Ollama server and save your choice to the extension configuration. You can also edit the settings from the Settings UI or open them with the sliders button in the chat header.

### Context Window

Every chat request sends `options.num_ctx` set to `ollamaFileAgent.contextLength`, overriding the Ollama server's default context length for requests from this extension. The active header shows the model and its current context size.

If Ollama reports that the prompt is longer than the available context length, increase `ollamaFileAgent.contextLength`, for example to `16384` or `32768`. Larger context windows use more RAM or GPU memory and can slow down generation. The value cannot exceed the maximum context length supported by the selected model.

## Commands

| Command | Description |
| --- | --- |
| **Ollama File Agent: Open Chat** | Reveals the sidebar chat view and focuses the prompt input. |
| **Ollama File Agent: Ask About Active File** | Reveals the sidebar chat view and asks for a prompt in a quick input box. |
| **Ollama File Agent: Select Model** | Lists the models installed on the configured Ollama server and updates `ollamaFileAgent.model`. |

## How It Works

For each prompt, the extension builds a chat request for Ollama's `/api/chat` endpoint with:

- A system message instructing the model to answer from the supplied file and return Markdown.
- A user message containing the active file's name, path, language, complete text, and your prompt.

The request uses `stream: true` and includes `options.num_ctx` from `ollamaFileAgent.contextLength`. The returned newline-delimited JSON chunks are displayed in the chat view as they arrive. Connection failures, missing models, HTTP errors, context length errors, and malformed responses are shown directly in the chat view.

If you hide or close and reopen the chat view, the current conversation is restored in memory while the extension stays active. Starting a new chat clears it.

## Privacy

The extension talks only to the Ollama server you configure. The active file and your prompt are sent to that server. Nothing is sent to any other service by this extension.

## Development

```powershell
npm install
npm run compile
npm test
npm run package
code --install-extension .\ollama-file-agent-0.3.0.vsix
```

Press `F5` in Visual Studio Code to launch an Extension Development Host with this extension loaded.

Project conventions and architecture notes for AI coding agents are documented in [AGENTS.md](AGENTS.md).

The source is organized into:

- `src/chat` - prompt construction, Ollama service, and conversation controller.
- `src/ollama` - streaming HTTP client for the Ollama API.
- `src/config` - extension settings.
- `src/vscode` - active file tracking, sidebar chat view provider, webview HTML, and model selection.
- `src/webview` - message protocol shared with the webview script.
- `media` - Activity Bar icon, chat view stylesheet, and browser script.
- `src/test` - unit tests for the core behavior.
