"use strict";
const vscode = acquireVsCodeApi();
const elements = {
  messages: document.getElementById("messages"),
  messageList: document.getElementById("message-list"),
  emptyState: document.getElementById("empty-state"),
  emptyTitle: document.getElementById("empty-title"),
  emptyDescription: document.getElementById("empty-description"),
  suggestions: document.getElementById("suggestions"),
  fileContext: document.getElementById("file-context"),
  fileName: document.getElementById("file-name"),
  modelContext: document.getElementById("model-context"),
  modelName: document.getElementById("model-name"),
  modelLabel: document.getElementById("model-label"),
  promptInput: document.getElementById("prompt-input"),
  sendButton: document.getElementById("send-button"),
  sendButtonLabel: document.getElementById("send-button-label"),
  stopButton: document.getElementById("stop-button"),
  askModeButton: document.getElementById("ask-mode-button"),
  editModeButton: document.getElementById("edit-mode-button"),
  clearButton: document.getElementById("clear-button"),
  settingsButton: document.getElementById("settings-button"),
  notice: document.getElementById("notice")
};
const EMPTY_STATE_PRESETS = {
  ask: {
    title: "Ask about the file you are editing",
    describe: (fileName) =>
      `Your prompt and the complete contents of ${fileName} are sent to your configured Ollama model. The streamed answer appears here.`,
    suggestions: [
      { label: "Explain this file", prompt: "Explain what this file does." },
      {
        label: "Find bugs and edge cases",
        prompt: "Find bugs, edge cases, and risky assumptions in this file."
      },
      {
        label: "Suggest improvements",
        prompt: "Suggest concrete improvements to this file and explain why they help."
      }
    ]
  },
  edit: {
    title: "Ask Ollama to edit this file",
    describe: (fileName) =>
      `Describe the change you want. Ollama proposes an updated version of ${fileName} that you can review in a diff before applying it.`,
    suggestions: [
      {
        label: "Add error handling",
        prompt: "Add appropriate error handling to this file without changing unrelated behavior."
      },
      {
        label: "Add clarifying comments",
        prompt: "Add concise comments that explain the non-obvious logic in this file."
      },
      {
        label: "Improve readability",
        prompt: "Refactor this file for readability without changing its behavior."
      }
    ]
  }
};
const messageEntries = new Map();
const pendingRenderEntries = new Set();
let session = { activeFile: null, model: "", baseUrl: "", contextLength: 0, isGenerating: false };
let composerMode = "ask";
let pendingPrompt = "";
let noticeTimeoutId = 0;
let renderFrameId = 0;
const FENCE_PATTERN = /^\s*(```|~~~)\s*([^`\s]*)/;
const HEADING_PATTERN = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const UNORDERED_LIST_PATTERN = /^\s*[-*+]\s+(.*)$/;
const ORDERED_LIST_PATTERN = /^\s*\d+[.)]\s+(.*)$/;
const BLOCKQUOTE_PATTERN = /^\s*>\s?(.*)$/;
const HORIZONTAL_RULE_PATTERN = /^\s*([-*_])(?:\s*\1){2,}\s*$/;
elements.sendButton.addEventListener("click", submitPrompt);
elements.stopButton.addEventListener("click", () => {
  postToExtension({ type: "stopGeneration" });
});
elements.clearButton.addEventListener("click", () => {
  hideNotice();
  postToExtension({ type: "clearConversation" });
});
elements.modelContext.addEventListener("click", () => {
  postToExtension({ type: "selectModel" });
});
elements.settingsButton.addEventListener("click", () => {
  postToExtension({ type: "openSettings" });
});
elements.promptInput.addEventListener("input", () => {
  resizePromptInput();
  updateComposer();
  hideNotice();
});
elements.promptInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    submitPrompt();
  }
});
elements.messageList.addEventListener("click", handleMessageListClick);
elements.askModeButton.addEventListener("click", () => {
  setComposerMode("ask");
});
elements.editModeButton.addEventListener("click", () => {
  setComposerMode("edit");
});
window.addEventListener("message", (event) => {
  handleExtensionMessage(event.data);
});
renderEmptyStateCopy();
postToExtension({ type: "ready" });
function postToExtension(message) {
  vscode.postMessage(message);
}
function setComposerMode(nextMode) {
  if (nextMode !== "ask" && nextMode !== "edit") {
    return;
  }
  composerMode = nextMode;
  const isAskMode = composerMode === "ask";
  elements.askModeButton.classList.toggle("is-active", isAskMode);
  elements.askModeButton.setAttribute("aria-pressed", String(isAskMode));
  elements.editModeButton.classList.toggle("is-active", !isAskMode);
  elements.editModeButton.setAttribute("aria-pressed", String(!isAskMode));
  renderEmptyStateCopy();
  updateComposer();
  focusPromptInput();
}
function renderEmptyStateCopy() {
  const preset = EMPTY_STATE_PRESETS[composerMode];
  const fileName = session.activeFile ? session.activeFile.name : "the active file";
  elements.emptyTitle.textContent = preset.title;
  elements.emptyDescription.textContent = preset.describe(fileName);
  elements.suggestions.replaceChildren();
  for (const suggestion of preset.suggestions) {
    const suggestionButton = document.createElement("button");
    suggestionButton.type = "button";
    suggestionButton.className = "suggestion";
    suggestionButton.textContent = suggestion.label;
    suggestionButton.disabled = !session.activeFile;
    suggestionButton.addEventListener("click", () => {
      setPrompt(suggestion.prompt);
    });
    elements.suggestions.appendChild(suggestionButton);
  }
}
function submitPrompt() {
  const prompt = elements.promptInput.value.trim();
  if (prompt.length === 0 || session.isGenerating) {
    return;
  }
  if (!session.activeFile) {
    showNotice("Open a file in the editor before sending a prompt.", "error");
    return;
  }
  pendingPrompt = prompt;
  elements.promptInput.value = "";
  resizePromptInput();
  updateComposer();
  hideNotice();
  postToExtension({ type: "sendPrompt", prompt, mode: composerMode });
}
function setPrompt(prompt) {
  elements.promptInput.value = prompt;
  resizePromptInput();
  updateComposer();
  focusPromptInput();
}
function focusPromptInput() {
  if (elements.promptInput.disabled) {
    return;
  }
  elements.promptInput.focus();
  const cursorPosition = elements.promptInput.value.length;
  elements.promptInput.setSelectionRange(cursorPosition, cursorPosition);
}
function resizePromptInput() {
  const maximumHeight = 180;
  elements.promptInput.style.height = "auto";
  const contentHeight = elements.promptInput.scrollHeight;
  elements.promptInput.style.height = `${Math.min(contentHeight, maximumHeight)}px`;
  elements.promptInput.style.overflowY = contentHeight > maximumHeight ? "auto" : "hidden";
}
function updateComposer() {
  const activeFile = session.activeFile;
  const hasActiveFile = Boolean(activeFile);
  const isEditMode = composerMode === "edit";
  elements.promptInput.disabled = !hasActiveFile;
  if (hasActiveFile) {
    elements.promptInput.placeholder = isEditMode
      ? `Describe how to edit ${activeFile.name}...`
      : `Ask about ${activeFile.name}...`;
  } else {
    elements.promptInput.placeholder = isEditMode
      ? "Open a file to propose an edit..."
      : "Open a file to ask a question...";
  }
  elements.sendButtonLabel.textContent = isEditMode ? "Propose" : "Send";
  elements.sendButton.title = isEditMode ? "Propose edit (Enter)" : "Send prompt (Enter)";
  elements.sendButton.setAttribute("aria-label", isEditMode ? "Propose edit" : "Send prompt");
  elements.sendButton.hidden = session.isGenerating;
  elements.stopButton.hidden = !session.isGenerating;
  elements.sendButton.disabled =
    session.isGenerating ||
    !hasActiveFile ||
    elements.promptInput.value.trim().length === 0;
}
function updateActionButtons() {
  elements.clearButton.disabled = messageEntries.size === 0;
}
function handleExtensionMessage(message) {
  if (!message || typeof message !== "object") {
    return;
  }
  switch (message.type) {
    case "hydrate":
      hydrate(message.session, message.messages);
      break;
    case "sessionChanged":
      applySession(message.session);
      break;
    case "messageAdded":
      addMessage(message.message);
      break;
    case "messageDelta":
      appendMessageDelta(message.messageId, message.contentDelta);
      break;
    case "messageUpdated":
      replaceMessage(message.message);
      break;
    case "conversationCleared":
      clearMessages();
      break;
    case "promptRejected":
      handlePromptRejected(message.message);
      break;
    case "notice":
      showNotice(message.message, message.severity);
      break;
    case "focusPrompt":
      focusPromptInput();
      break;
  }
}
function hydrate(nextSession, messages) {
  applySession(nextSession);
  messageEntries.clear();
  pendingRenderEntries.clear();
  elements.messageList.replaceChildren();
  if (Array.isArray(messages)) {
    for (const message of messages) {
      appendMessage(message, false);
    }
  }
  updateEmptyState();
  scrollToBottom();
}
function applySession(nextSession) {
  const safeSession = nextSession || {};
  session = {
    activeFile: safeSession.activeFile || null,
    model: typeof safeSession.model === "string" ? safeSession.model : "",
    baseUrl: typeof safeSession.baseUrl === "string" ? safeSession.baseUrl : "",
    contextLength: typeof safeSession.contextLength === "number" ? safeSession.contextLength : 0,
    isGenerating: Boolean(safeSession.isGenerating)
  };
  const activeFile = session.activeFile;
  const contextLabel = session.contextLength > 0 ? ` · ${session.contextLength} ctx` : "";
  elements.modelName.textContent = session.model || "Not configured";
  elements.modelLabel.textContent = session.model
    ? `Model: ${session.model}${contextLabel}`
    : "No model selected";
  if (session.model) {
    const endpointDescription = session.baseUrl ? ` at ${session.baseUrl}` : "";
    const windowDescription =
      session.contextLength > 0
        ? ` with a ${session.contextLength}-token context window`
        : "";
    elements.modelContext.title = `Using ${session.model}${endpointDescription}${windowDescription}. Click to select another model.`;
  } else {
    elements.modelContext.title = "Select an Ollama model";
  }
  elements.fileName.textContent = activeFile ? activeFile.name : "No active file";
  elements.fileContext.classList.toggle("is-empty", !activeFile);
  elements.fileContext.title = activeFile
    ? `${activeFile.path} (${activeFile.languageId})`
    : "No active text editor file";
  renderEmptyStateCopy();
  updateComposer();
}
function handlePromptRejected(message) {
  showNotice(message, "error");
  if (pendingPrompt && elements.promptInput.value.trim().length === 0) {
    elements.promptInput.value = pendingPrompt;
    resizePromptInput();
    updateComposer();
  }
  pendingPrompt = "";
}
function showNotice(message, severity) {
  if (!message) {
    return;
  }
  const isError = severity === "error";
  elements.notice.textContent = message;
  elements.notice.className = `notice ${isError ? "notice-error" : "notice-info"}`;
  elements.notice.hidden = false;
  window.clearTimeout(noticeTimeoutId);
  noticeTimeoutId = window.setTimeout(() => {
    elements.notice.hidden = true;
  }, isError ? 10000 : 5000);
}
function hideNotice() {
  window.clearTimeout(noticeTimeoutId);
  elements.notice.hidden = true;
}
function updateEmptyState() {
  const isEmpty = messageEntries.size === 0;
  elements.emptyState.hidden = !isEmpty;
  elements.messageList.hidden = isEmpty;
  updateActionButtons();
}
function clearMessages() {
  messageEntries.clear();
  pendingRenderEntries.clear();
  pendingPrompt = "";
  elements.messageList.replaceChildren();
  updateEmptyState();
  hideNotice();
}
function addMessage(message) {
  if (!message) {
    return;
  }
  if (message.role === "user") {
    pendingPrompt = "";
  }
  appendMessage(message, true);
  updateEmptyState();
}
function appendMessage(message, shouldScroll) {
  const entry = createMessageEntry(message);
  messageEntries.set(message.id, entry);
  elements.messageList.appendChild(entry.article);
  renderMessageEntry(entry);
  if (shouldScroll) {
    scrollToBottom();
  }
}
function appendMessageDelta(messageId, contentDelta) {
  const entry = messageEntries.get(messageId);
  if (!entry || typeof contentDelta !== "string") {
    return;
  }
  entry.message = {
    ...entry.message,
    content: entry.message.content + contentDelta
  };
  scheduleMessageRender(entry);
}
function replaceMessage(message) {
  if (!message) {
    return;
  }
  const entry = messageEntries.get(message.id);
  if (!entry) {
    return;
  }
  if (message.role === "user") {
    pendingPrompt = "";
  }
  entry.message = { ...message };
  scheduleMessageRender(entry);
}
function scheduleMessageRender(entry) {
  pendingRenderEntries.add(entry);
  if (renderFrameId !== 0) {
    return;
  }
  renderFrameId = window.requestAnimationFrame(() => {
    renderFrameId = 0;
    const shouldFollowOutput = isNearBottom();
    for (const pendingEntry of pendingRenderEntries) {
      if (messageEntries.get(pendingEntry.message.id) === pendingEntry) {
        renderMessageEntry(pendingEntry);
      }
    }
    pendingRenderEntries.clear();
    if (shouldFollowOutput) {
      scrollToBottom();
    }
  });
}
function createMessageEntry(message) {
  const article = document.createElement("article");
  article.className = `message message-${message.role}`;
  article.dataset.messageId = message.id;
  const header = document.createElement("div");
  header.className = "message-header";
  const author = document.createElement("span");
  author.className = "message-author";
  author.textContent = message.role === "user" ? "You" : "Ollama";
  header.appendChild(author);
  if (message.role === "user" && message.mode === "edit") {
    const modeBadge = document.createElement("span");
    modeBadge.className = "message-mode";
    modeBadge.textContent = "Edit";
    header.appendChild(modeBadge);
  }
  if (message.role === "assistant" && message.model) {
    const model = document.createElement("span");
    model.className = "message-model";
    model.textContent = message.model;
    header.appendChild(model);
  }
  if (message.role === "user" && message.file) {
    const file = document.createElement("span");
    file.className = "message-file";
    file.textContent = message.file.name;
    file.title = `${message.file.path} (${message.file.languageId})`;
    header.appendChild(file);
  }
  const content = document.createElement("div");
  content.className =
    message.role === "user" ? "message-content" : "message-content markdown";
  const entry = { message: { ...message }, article, content };
  if (message.role === "assistant") {
    const editCard = document.createElement("div");
    editCard.className = "edit-card";
    editCard.hidden = true;
    const progress = document.createElement("div");
    progress.className = "message-progress";
    const spinner = document.createElement("span");
    spinner.className = "progress-spinner";
    spinner.setAttribute("aria-hidden", "true");
    const progressLabel = document.createElement("span");
    progressLabel.textContent =
      message.mode === "edit" ? "Generating file edit..." : "Generating answer...";
    progress.append(spinner, progressLabel);
    const errorBox = document.createElement("div");
    errorBox.className = "message-error";
    errorBox.setAttribute("role", "alert");
    const errorTitle = document.createElement("span");
    errorTitle.className = "message-error-title";
    errorTitle.textContent = "Request failed";
    const errorText = document.createElement("span");
    errorBox.append(errorTitle, errorText);
    const stoppedNote = document.createElement("div");
    stoppedNote.className = "message-note";
    stoppedNote.textContent = "Generation stopped.";
    article.append(header, content, editCard, progress, errorBox, stoppedNote);
    entry.editCard = editCard;
    entry.progress = progress;
    entry.errorBox = errorBox;
    entry.errorText = errorText;
    entry.stoppedNote = stoppedNote;
  } else {
    article.append(header, content);
  }
  return entry;
}
function renderMessageEntry(entry) {
  const message = entry.message;
  entry.article.classList.toggle("is-streaming", message.status === "streaming");
  if (message.role === "user") {
    entry.content.textContent = message.content;
    return;
  }
  entry.content.replaceChildren();
  if (message.content.length > 0) {
    renderMarkdown(entry.content, message.content);
  }
  renderEditCard(entry.editCard, message.proposedEdit);
  entry.progress.hidden = message.status !== "streaming";
  const hasError = message.status === "error";
  entry.errorBox.hidden = !hasError;
  if (hasError) {
    entry.errorText.textContent = message.error || "The Ollama request failed.";
  }
  entry.stoppedNote.hidden = message.status !== "stopped";
}
function renderEditCard(card, proposedEdit) {
  if (!card) {
    return;
  }
  if (!proposedEdit) {
    card.hidden = true;
    card.className = "edit-card";
    card.replaceChildren();
    return;
  }
  const status = proposedEdit.status;
  card.hidden = false;
  card.className = `edit-card is-${status}`;
  card.dataset.editId = proposedEdit.id;
  card.replaceChildren();
  const header = document.createElement("div");
  header.className = "edit-card-header";
  const titleRow = document.createElement("div");
  titleRow.className = "edit-card-title-row";
  const badge = document.createElement("span");
  badge.className = "edit-card-badge";
  badge.textContent = "Edit";
  const title = document.createElement("span");
  title.className = "edit-card-title";
  title.textContent = "Proposed file edit";
  titleRow.append(badge, title);
  const file = document.createElement("div");
  file.className = "edit-card-file";
  file.textContent = proposedEdit.filePath || proposedEdit.fileName;
  file.title = proposedEdit.filePath || proposedEdit.fileName;
  header.append(titleRow, file);
  card.appendChild(header);
  if (status === "pending" || status === "applying") {
    const isApplying = status === "applying";
    const actions = document.createElement("div");
    actions.className = "edit-card-actions";
    const applyButton = createEditButton(
      isApplying ? "Applying..." : "Apply to file",
      "apply",
      proposedEdit.id,
      true
    );
    applyButton.disabled = isApplying;
    const diffButton = createEditButton("View diff", "diff", proposedEdit.id, false);
    diffButton.disabled = isApplying;
    const discardButton = createEditButton("Discard", "discard", proposedEdit.id, false);
    discardButton.disabled = isApplying;
    actions.append(applyButton, diffButton, discardButton);
    const note = document.createElement("div");
    note.className = "edit-card-note";
    note.textContent = isApplying
      ? "Applying changes..."
      : "Review the diff before applying. The file changes only after you click Apply.";
    card.append(actions, note);
    return;
  }
  if (status === "applied") {
    const note = document.createElement("div");
    note.className = "edit-card-note edit-card-success";
    note.textContent = `Applied to ${proposedEdit.fileName}. Use Undo in the editor to revert.`;
    card.appendChild(note);
    return;
  }
  if (status === "discarded") {
    const note = document.createElement("div");
    note.className = "edit-card-note";
    note.textContent = "Proposed edit discarded.";
    card.appendChild(note);
    return;
  }
  const error = document.createElement("div");
  error.className = "edit-card-error";
  error.setAttribute("role", "alert");
  error.textContent = proposedEdit.error || "Could not apply the edit.";
  const actions = document.createElement("div");
  actions.className = "edit-card-actions";
  actions.append(
    createEditButton("View diff", "diff", proposedEdit.id, false),
    createEditButton("Dismiss", "discard", proposedEdit.id, false)
  );
  card.append(error, actions);
}
function createEditButton(label, action, editId, isPrimary) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `edit-button${isPrimary ? " edit-button-primary" : ""}`;
  button.dataset.editAction = action;
  button.dataset.editId = editId;
  button.textContent = label;
  return button;
}
function isNearBottom() {
  const scrollPosition =
    elements.messages.scrollHeight -
    elements.messages.scrollTop -
    elements.messages.clientHeight;
  return scrollPosition < 96;
}
function scrollToBottom() {
  elements.messages.scrollTop = elements.messages.scrollHeight;
}
function handleMessageListClick(event) {
  if (!(event.target instanceof Element)) {
    return;
  }
  const editButton = event.target.closest("[data-edit-action]");
  if (editButton) {
    event.preventDefault();
    const editAction = editButton.dataset.editAction;
    const editId = editButton.dataset.editId;
    if (!editId) {
      return;
    }
    if (editAction === "apply") {
      postToExtension({ type: "applyFileEdit", editId });
    } else if (editAction === "discard") {
      postToExtension({ type: "discardFileEdit", editId });
    } else if (editAction === "diff") {
      postToExtension({ type: "openFileEditDiff", editId });
    }
    return;
  }
  const target = event.target.closest("a.external-link");
  if (!target) {
    return;
  }
  event.preventDefault();
  const url = target.getAttribute("href");
  if (url) {
    postToExtension({ type: "openExternal", url });
  }
}
function renderMarkdown(container, source) {
  const fragment = document.createDocumentFragment();
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  let lineIndex = 0;
  while (lineIndex < lines.length) {
    const line = lines[lineIndex];
    const fenceMatch = FENCE_PATTERN.exec(line);
    if (fenceMatch) {
      const fenceMarker = fenceMatch[1];
      const language = fenceMatch[2] || "";
      const codeLines = [];
      lineIndex += 1;
      while (lineIndex < lines.length && !isClosingFence(lines[lineIndex], fenceMarker)) {
        codeLines.push(lines[lineIndex]);
        lineIndex += 1;
      }
      if (lineIndex < lines.length) {
        lineIndex += 1;
      }
      fragment.appendChild(createCodeBlock(codeLines.join("\n"), language));
      continue;
    }
    if (line.trim().length === 0) {
      lineIndex += 1;
      continue;
    }
    const headingMatch = HEADING_PATTERN.exec(line);
    if (headingMatch) {
      const headingLevel = headingMatch[1].length;
      const heading = document.createElement(`h${headingLevel}`);
      appendInlineContent(heading, headingMatch[2]);
      fragment.appendChild(heading);
      lineIndex += 1;
      continue;
    }
    if (HORIZONTAL_RULE_PATTERN.test(line)) {
      fragment.appendChild(document.createElement("hr"));
      lineIndex += 1;
      continue;
    }
    if (BLOCKQUOTE_PATTERN.test(line)) {
      const quoteLines = [];
      while (lineIndex < lines.length) {
        const quoteMatch = BLOCKQUOTE_PATTERN.exec(lines[lineIndex]);
        if (!quoteMatch) {
          break;
        }
        quoteLines.push(quoteMatch[1]);
        lineIndex += 1;
      }
      const blockquote = document.createElement("blockquote");
      const quoteParagraph = document.createElement("p");
      appendInlineContent(quoteParagraph, quoteLines.join(" "));
      blockquote.appendChild(quoteParagraph);
      fragment.appendChild(blockquote);
      continue;
    }
    if (UNORDERED_LIST_PATTERN.test(line)) {
      const list = document.createElement("ul");
      while (lineIndex < lines.length) {
        const listMatch = UNORDERED_LIST_PATTERN.exec(lines[lineIndex]);
        if (!listMatch) {
          break;
        }
        const listItem = document.createElement("li");
        appendInlineContent(listItem, listMatch[1]);
        list.appendChild(listItem);
        lineIndex += 1;
      }
      fragment.appendChild(list);
      continue;
    }
    if (ORDERED_LIST_PATTERN.test(line)) {
      const list = document.createElement("ol");
      while (lineIndex < lines.length) {
        const listMatch = ORDERED_LIST_PATTERN.exec(lines[lineIndex]);
        if (!listMatch) {
          break;
        }
        const listItem = document.createElement("li");
        appendInlineContent(listItem, listMatch[1]);
        list.appendChild(listItem);
        lineIndex += 1;
      }
      fragment.appendChild(list);
      continue;
    }
    const paragraphLines = [];
    while (
      lineIndex < lines.length &&
      lines[lineIndex].trim().length > 0 &&
      !isBlockStart(lines[lineIndex])
    ) {
      paragraphLines.push(lines[lineIndex].trim());
      lineIndex += 1;
    }
    if (paragraphLines.length === 0) {
      paragraphLines.push(line.trim());
      lineIndex += 1;
    }
    const paragraph = document.createElement("p");
    appendInlineContent(paragraph, paragraphLines.join(" "));
    fragment.appendChild(paragraph);
  }
  container.replaceChildren(fragment);
}
function isBlockStart(line) {
  return (
    FENCE_PATTERN.test(line) ||
    HEADING_PATTERN.test(line) ||
    HORIZONTAL_RULE_PATTERN.test(line) ||
    BLOCKQUOTE_PATTERN.test(line) ||
    UNORDERED_LIST_PATTERN.test(line) ||
    ORDERED_LIST_PATTERN.test(line)
  );
}
function isClosingFence(line, fenceMarker) {
  const trimmedLine = line.trim();
  return (
    trimmedLine.startsWith(fenceMarker) &&
    trimmedLine.slice(fenceMarker.length).trim().length === 0
  );
}
function appendInlineContent(parent, text) {
  const inlinePattern =
    /(`+)([^`\n]*?)\1|\*\*([^*\n]+?)\*\*|\*([^*\n]+?)\*|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g;
  let lastIndex = 0;
  let match = inlinePattern.exec(text);
  while (match !== null) {
    if (match.index > lastIndex) {
      parent.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
    }
    if (match[2] !== undefined) {
      const code = document.createElement("code");
      code.textContent = match[2];
      parent.appendChild(code);
    } else if (match[3] !== undefined) {
      const strong = document.createElement("strong");
      appendInlineContent(strong, match[3]);
      parent.appendChild(strong);
    } else if (match[4] !== undefined) {
      const emphasis = document.createElement("em");
      appendInlineContent(emphasis, match[4]);
      parent.appendChild(emphasis);
    } else if (match[5] !== undefined && match[6] !== undefined) {
      const link = document.createElement("a");
      link.className = "external-link";
      link.textContent = match[5];
      link.href = match[6];
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      parent.appendChild(link);
    }
    lastIndex = inlinePattern.lastIndex;
    match = inlinePattern.exec(text);
  }
  if (lastIndex < text.length) {
    parent.appendChild(document.createTextNode(text.slice(lastIndex)));
  }
}
function createCodeBlock(code, language) {
  const wrapper = document.createElement("div");
  wrapper.className = "code-block";
  const header = document.createElement("div");
  header.className = "code-header";
  const languageLabel = document.createElement("span");
  languageLabel.className = "code-language";
  languageLabel.textContent = language || "code";
  const copyButton = document.createElement("button");
  copyButton.type = "button";
  copyButton.className = "copy-button";
  copyButton.textContent = "Copy";
  copyButton.title = "Copy code";
  copyButton.setAttribute("aria-label", "Copy code");
  let resetTimerId = 0;
  copyButton.addEventListener("click", async () => {
    try {
      await copyText(code);
      copyButton.textContent = "Copied";
    } catch {
      copyButton.textContent = "Copy failed";
    }
    window.clearTimeout(resetTimerId);
    resetTimerId = window.setTimeout(() => {
      copyButton.textContent = "Copy";
    }, 1600);
  });
  header.append(languageLabel, copyButton);
  const pre = document.createElement("pre");
  const codeElement = document.createElement("code");
  const safeLanguageClass = language.replace(/[^\w.+#-]/g, "");
  if (safeLanguageClass) {
    codeElement.className = `language-${safeLanguageClass}`;
  }
  codeElement.textContent = code;
  pre.appendChild(codeElement);
  wrapper.append(header, pre);
  return wrapper;
}
async function copyText(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
    }
  }
  const helper = document.createElement("textarea");
  helper.value = text;
  helper.className = "clipboard-helper";
  helper.setAttribute("readonly", "");
  document.body.appendChild(helper);
  helper.select();
  const copied = document.execCommand("copy");
  helper.remove();
  if (!copied) {
    throw new Error("Copy failed");
  }
}
