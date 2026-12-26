import { randomBytes } from "node:crypto";
import { Uri, type Webview } from "vscode";
export function createChatWebviewHtml(webview: Webview, extensionUri: Uri): string {
  const nonce = randomBytes(16).toString("base64");
  const stylesheetUri = webview.asWebviewUri(
    Uri.joinPath(extensionUri, "media", "chat.css"),
  );
  const scriptUri = webview.asWebviewUri(
    Uri.joinPath(extensionUri, "media", "chat.js"),
  );
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
  <link rel="stylesheet" href="${stylesheetUri}">
  <title>Ollama File Agent</title>
</head>
<body>
  <div class="app">
    <header class="app-header">
      <div class="brand">
        <span class="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M5 7l5 5-5 5"></path>
            <path d="M12 17h7"></path>
          </svg>
        </span>
        <div class="brand-text">
          <h1 class="brand-title">Ollama File Agent</h1>
          <p id="model-label" class="brand-subtitle">No model selected</p>
        </div>
      </div>
      <div class="header-actions">
        <button id="clear-button" class="icon-button" type="button" title="New chat" aria-label="New chat" disabled>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
            <path d="M12 5v14"></path>
            <path d="M5 12h14"></path>
          </svg>
        </button>
        <button id="settings-button" class="icon-button" type="button" title="Open extension settings" aria-label="Open extension settings">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
            <path d="M4 7h8"></path>
            <path d="M16 7h4"></path>
            <circle cx="14" cy="7" r="2"></circle>
            <path d="M4 17h4"></path>
            <path d="M12 17h8"></path>
            <circle cx="10" cy="17" r="2"></circle>
          </svg>
        </button>
      </div>
    </header>
    <section class="context-bar" aria-label="Request context">
      <div id="file-context" class="context-chip file-chip is-empty" title="No active text editor file">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"></path>
          <path d="M14 3v5h5"></path>
        </svg>
        <span class="context-label">File</span>
        <span id="file-name" class="context-value">No active file</span>
      </div>
      <button id="model-context" class="context-chip model-chip" type="button" title="Select Ollama model">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"></path>
          <path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"></path>
        </svg>
        <span class="context-label">Model</span>
        <span id="model-name" class="context-value">Not configured</span>
      </button>
    </section>
    <main id="messages" class="messages" role="log" aria-live="polite" aria-label="Conversation">
      <section id="empty-state" class="empty-state" aria-label="Getting started">
        <div class="empty-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
            <path d="M9 8.5L7 10.5l2 2"></path>
            <path d="M13 8.5l2 2-2 2"></path>
          </svg>
        </div>
        <h2 id="empty-title" class="empty-title">Ask about the file you are editing</h2>
        <p id="empty-description" class="empty-description">Your prompt and the complete contents of the active file are sent to your configured Ollama model. The streamed answer appears here.</p>
        <div id="suggestions" class="suggestions" aria-label="Suggested prompts"></div>
      </section>
      <div id="message-list" class="message-list"></div>
    </main>
    <div id="notice" class="notice" role="alert" hidden></div>
    <footer class="composer-area">
      <div class="composer-toolbar">
        <div class="mode-switch" role="group" aria-label="Prompt mode">
          <button id="ask-mode-button" class="mode-button is-active" type="button" aria-pressed="true" title="Ask questions about the open file">Ask</button>
          <button id="edit-mode-button" class="mode-button" type="button" aria-pressed="false" title="Ask Ollama to propose an edit for the open file">Edit file</button>
        </div>
      </div>
      <div class="composer">
        <textarea id="prompt-input" rows="1" placeholder="Open a file to ask a question..." aria-label="Prompt" disabled></textarea>
        <button id="send-button" class="send-button" type="button" title="Send prompt (Enter)" aria-label="Send prompt" disabled>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M22 2L11 13"></path>
            <path d="M22 2l-7 20-4-9-9-4z"></path>
          </svg>
          <span id="send-button-label">Send</span>
        </button>
        <button id="stop-button" class="stop-button" type="button" title="Stop generating" aria-label="Stop generating" hidden>
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <rect x="6" y="6" width="12" height="12" rx="2"></rect>
          </svg>
          <span>Stop</span>
        </button>
      </div>
      <p class="composer-hint">The entire active file is sent with each prompt. <kbd>Enter</kbd> to send, <kbd>Shift</kbd>+<kbd>Enter</kbd> for a new line.</p>
    </footer>
  </div>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
}
