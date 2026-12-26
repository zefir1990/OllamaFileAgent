# Ollama File Agent - Agent Guide

This document describes conventions and constraints for AI coding agents working in this repository. Global agent instructions still apply. This file adds project-specific guidance.

## Project Overview

Ollama File Agent is a Visual Studio Code extension written in TypeScript. It sends the complete active editor file and a user prompt to a local Ollama server, streams the response, and displays it in a Markdown-rendered webview chat view in the left sidebar, opened from an Activity Bar icon.

- Extension API: `@types/vscode` 1.95, engine `^1.95.0`
- Language: TypeScript with `NodeNext` modules compiled to CommonJS in `dist/`
- Runtime dependencies: none; use Node built-ins, the VS Code API, and browser APIs
- Webview: plain HTML, CSS, and JavaScript in `media/`, no framework
- Tests: Node built-in test runner (`node:test`) against compiled files in `dist/test/`

## Commands

```powershell
npm install
npm run compile
npm test
npm run package
node --check media/chat.js
```

- `npm test` compiles TypeScript and runs all unit tests. Run it after behavior changes.
- `npm run package` runs the prepublish compile and produces `ollama-file-agent-0.3.0.vsix`.
- Git is available at `C:\git\cmd\git.exe` and may not be on `PATH`.
- Always verify changes with the native tools above before reporting completion.

## Architecture

- `src/extension.ts` - activation, command registration, webview view registration, dependency wiring.
- `src/chat/ChatController.ts` - conversation state, prompt validation, streaming orchestration, cancellation, view notifications. Must not import `vscode`.
- `src/chat/PromptBuilder.ts` - builds the system and user messages including the full file. Must not import `vscode`.
- `src/chat/OllamaChatService.ts` - connects prompt answering and model listing to a configured Ollama client factory. Must not import `vscode`.
- `src/chat/FileContext.ts` - file context, file summary, and active file provider abstractions. Must not import `vscode`.
- `src/chat/AnswerService.ts` - segregated interfaces for prompt answering and model listing.
- `src/ollama/OllamaClient.ts` - Ollama HTTP and NDJSON streaming client. Must not import `vscode`.
- `src/config/AgentSettings.ts` - setting names, defaults, context length normalization, and settings provider interfaces. Must not import `vscode`.
- `src/config/ConfigurationService.ts` - VS Code configuration reads and model persistence.
- `src/vscode/ActiveDocumentTracker.ts` - tracks the active or most recently active text document.
- `src/vscode/ChatSidebarViewProvider.ts` - left sidebar webview view resolution, focus command, webview-to-extension message routing, and view lifecycle.
- `src/vscode/ChatViewHtml.ts` - generates the webview HTML with CSP and nonce.
- `src/vscode/ModelSelectionService.ts` - Ollama model quick pick and config update.
- `src/webview/ChatProtocol.ts` - typed message protocol and runtime guard for messages from the webview.
- `media/chat.js` - webview behavior and safe DOM-based Markdown rendering.
- `media/chat.css` - VS Code theme-aware chat styles.
- `media/activity-bar-icon.svg` - monochrome Activity Bar icon using `currentColor`.
- `src/test/` - unit tests and test fakes.

Keep core chat, prompt, and Ollama logic free of `vscode` imports so it stays unit-testable with Node. Put VS Code integration in `src/vscode/`, `src/config/ConfigurationService.ts`, and `src/extension.ts`.

## Coding Rules

- Do not write code comments under any circumstances. Code must be self-documenting through names and structure.
- Prefer strict typing everywhere. Do not introduce `any`; avoid unsafe casts unless justified at an API boundary.
- Keep `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, and unused checks enabled in `tsconfig.json`.
- Use full descriptive names for variables, functions, and constants.
- Follow Clean Code, Single Responsibility, interface segregation, dependency injection, and DRY.
- Use native libraries and platform APIs. Do not add runtime dependencies without a clear need.
- Avoid unnecessary blank lines; keep files compact and readable.
- Preserve unrelated code and existing behavior when making changes.
- Use GoF-style patterns where they clarify boundaries, such as factories for clients, adapters for Ollama, and observer-style view notifications.

## Behavioral Invariants

- Every prompt sends the entire active file content read at send time, including unsaved changes. Never switch to sending only a selection.
- The model, server URL, and context window come from `ollamaFileAgent.model`, `ollamaFileAgent.baseUrl`, and `ollamaFileAgent.contextLength`.
- Send `options.num_ctx` with every chat request from the normalized context length setting. Do not hardcode a context window in the client or service.
- Keep the default context length at `8192` and reject values below `512` by falling back to the default.
- Keep the Activity Bar container id `ollamaFileAgent` and webview view id `ollamaFileAgent.chatView` in sync with `package.json` and `CHAT_VIEW_ID` in `ChatSidebarViewProvider.ts`.
- Keep the chat in the left sidebar webview view. `Open Chat` and `Ask About Active File` reveal it through the view focus command.
- While the chat webview has focus, retain the last active text editor file; ignore `undefined` active editor events.
- If no file is open, reject prompts before calling Ollama. If the model is blank, reject prompts with an actionable message.
- A rejected prompt must notify the webview so the input can be restored.
- Stream Ollama `/api/chat` responses with `stream: true` and display incremental chunks.
- Stopping, clearing, disposing the chat view, or disposing the controller must abort the active request and must not allow late chunks to mutate cleared conversations.
- Keep conversation history in memory in `ChatController`; hiding or reopening the chat view restores it.
- Keep the webview view context when hidden via `retainContextWhenHidden`, and still support re-resolution and hydration on `ready`.
- Preserve meaningful error messages for connection failures, API errors, malformed streams, and empty answers.
- Do not add telemetry or send data anywhere except the configured Ollama server.

## Webview And Security Rules

- Render model output with DOM APIs and `textContent`. Never assign untrusted content to `innerHTML`.
- Keep the strict CSP in `ChatViewHtml.ts` and use the nonce for scripts. Webview scripts and styles must load only from local media resources.
- Validate every message from the webview with `isWebviewToExtensionMessage` before handling it.
- Open external links only through the `openExternal` message, and only for `http:` and `https:` URLs via `env.openExternal`.
- Escape file metadata placed into prompt attributes in `PromptBuilder.ts`.
- Preserve VS Code theme variables and accessibility attributes in the webview.

## Testing Guidance

- Add unit tests for pure logic changes in `src/test/`.
- Use fakes and dependency injection instead of importing `vscode` in tests.
- Cover success, validation failure, API failure, cancellation, and state-reset paths when changing controller behavior.
- For stream parsing changes, cover chunk boundaries, UTF-8 multi-byte splits, final lines without newlines, API errors, malformed JSON, abort errors, and empty answers.
- Validate `media/chat.js` syntax with `node --check media/chat.js` after edits.
- Real Ollama integration checks are optional and require a running server and installed model.

## Packaging

- `main` points to `dist/extension.js`.
- `.vscodeignore` excludes source, tests, source maps, configuration, and `node_modules`.
- Keep `package.json` metadata, views containers, views, commands, menus, and configuration in sync with `src/extension.ts`, `src/vscode/ChatSidebarViewProvider.ts`, and `src/config/AgentSettings.ts`.
- Update `README.md` and `CHANGELOG.md` when user-facing behavior or commands change.
