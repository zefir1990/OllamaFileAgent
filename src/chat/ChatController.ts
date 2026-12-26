import { randomUUID } from "node:crypto";
import type { AgentSettingsProvider } from "../config/AgentSettings";
import { isAbortError } from "../shared/AbortError";
import { getErrorMessage } from "../shared/ErrorMessage";
import type {
  ChatMessageRole,
  ChatMessageStatus,
  ChatMessageView,
  ChatPromptMode,
  ChatSessionView,
  ExtensionToWebviewMessage,
  NoticeSeverity,
  ProposedFileEditStatus,
  ProposedFileEditView,
  WebviewToExtensionMessage,
} from "../webview/ChatProtocol";
import type { PromptAnswerService } from "./AnswerService";
import type { FileEditHandler, FileEditRequest } from "./FileEditHandler";
import { extractUpdatedFileContent } from "./FileEditParser";
import {
  summarizeFileContext,
  type ActiveFileProvider,
  type FileContext,
  type FileSummary,
} from "./FileContext";
export interface ChatViewChannel {
  postMessage(message: ExtensionToWebviewMessage): void;
}
interface ChatMessageState {
  readonly id: string;
  readonly role: ChatMessageRole;
  readonly mode: ChatPromptMode;
  readonly file?: FileSummary;
  readonly model?: string;
  content: string;
  status: ChatMessageStatus;
  error?: string;
  editId?: string;
}
interface FileEditRecord {
  readonly id: string;
  readonly message: ChatMessageState;
  readonly request: FileEditRequest;
  status: ProposedFileEditStatus;
  error?: string;
}
export class ChatController {
  private view: ChatViewChannel | undefined;
  private messages: ChatMessageState[] = [];
  private abortController: AbortController | undefined;
  private readonly fileEdits = new Map<string, FileEditRecord>();
  constructor(
    private readonly answerService: PromptAnswerService,
    private readonly activeFileProvider: ActiveFileProvider,
    private readonly settingsProvider: AgentSettingsProvider,
    private readonly fileEditHandler: FileEditHandler,
  ) {}
  attachView(view: ChatViewChannel): void {
    this.view = view;
  }
  detachView(view: ChatViewChannel): void {
    if (this.view !== view) {
      return;
    }
    this.view = undefined;
    this.cancelActiveRequest();
    for (const message of this.messages) {
      if (message.status === "streaming") {
        message.status = "stopped";
        if (message.mode === "edit") {
          message.content = "";
        }
      }
    }
  }
  processMessage(message: WebviewToExtensionMessage): void {
    switch (message.type) {
      case "ready":
        this.postHydrate();
        return;
      case "sendPrompt":
        this.submitPrompt(message.prompt, message.mode);
        return;
      case "stopGeneration":
        this.stopGeneration();
        return;
      case "clearConversation":
        this.clearConversation();
        return;
      case "applyFileEdit":
        void this.applyFileEdit(message.editId);
        return;
      case "discardFileEdit":
        this.discardFileEdit(message.editId);
        return;
      case "openFileEditDiff":
        void this.openFileEditDiff(message.editId);
        return;
      default:
        return;
    }
  }
  submitPrompt(rawPrompt: string, mode: ChatPromptMode = "ask"): void {
    if (this.abortController) {
      this.showNotice("Wait for the current answer to finish or stop it first.", "info");
      return;
    }
    const prompt = rawPrompt.trim();
    if (prompt.length === 0) {
      this.rejectPrompt("Enter a prompt before sending.");
      return;
    }
    const fileContext = this.activeFileProvider.getActiveFileContext();
    if (!fileContext) {
      this.rejectPrompt("Open a file in the editor before sending a prompt.");
      return;
    }
    const modelName = this.settingsProvider.getSettings().model.trim();
    if (modelName.length === 0) {
      this.rejectPrompt(
        'No Ollama model is configured. Set "ollamaFileAgent.model" in Settings or run "Ollama File Agent: Select Model".',
      );
      return;
    }
    void this.generateAnswer(prompt, fileContext, modelName, mode);
  }
  notifySessionChanged(): void {
    if (!this.view) {
      return;
    }
    this.view.postMessage({
      type: "sessionChanged",
      session: this.createSession(),
    });
  }
  dispose(): void {
    this.cancelActiveRequest();
    this.fileEdits.clear();
    this.view = undefined;
  }
  private async generateAnswer(
    prompt: string,
    fileContext: FileContext,
    modelName: string,
    mode: ChatPromptMode,
  ): Promise<void> {
    const requestAbortController = new AbortController();
    this.abortController = requestAbortController;
    const userMessage: ChatMessageState = {
      id: randomUUID(),
      role: "user",
      content: prompt,
      status: "complete",
      mode,
      file: summarizeFileContext(fileContext),
    };
    const assistantMessage: ChatMessageState = {
      id: randomUUID(),
      role: "assistant",
      content: "",
      status: "streaming",
      mode,
      model: modelName,
    };
    this.messages.push(userMessage, assistantMessage);
    this.post({ type: "messageAdded", message: this.createMessageView(userMessage) });
    this.post({ type: "messageAdded", message: this.createMessageView(assistantMessage) });
    this.notifySessionChanged();
    try {
      await this.answerService.streamAnswer(
        fileContext,
        prompt,
        mode,
        (contentDelta) => {
          if (this.abortController !== requestAbortController) {
            return;
          }
          assistantMessage.content += contentDelta;
          if (mode === "ask") {
            this.post({
              type: "messageDelta",
              messageId: assistantMessage.id,
              contentDelta,
            });
          }
        },
        requestAbortController.signal,
      );
      if (this.abortController !== requestAbortController) {
        return;
      }
      if (mode === "edit") {
        this.completeFileEdit(assistantMessage, fileContext);
        return;
      }
      assistantMessage.status = "complete";
      this.postMessageUpdated(assistantMessage);
    } catch (error) {
      if (this.abortController !== requestAbortController) {
        return;
      }
      if (isAbortError(error)) {
        assistantMessage.status = "stopped";
      } else {
        assistantMessage.status = "error";
        assistantMessage.error = getErrorMessage(error, "The Ollama request failed.");
      }
      if (mode === "edit") {
        assistantMessage.content = "";
      }
      this.postMessageUpdated(assistantMessage);
    } finally {
      if (this.abortController === requestAbortController) {
        this.abortController = undefined;
        this.notifySessionChanged();
      }
    }
  }
  private completeFileEdit(
    assistantMessage: ChatMessageState,
    fileContext: FileContext,
  ): void {
    let proposedContent: string;
    try {
      proposedContent = extractUpdatedFileContent(
        assistantMessage.content,
        fileContext.content,
      );
    } catch (error) {
      assistantMessage.status = "error";
      assistantMessage.error = getErrorMessage(
        error,
        "Ollama did not return a valid updated file.",
      );
      assistantMessage.content = "";
      this.postMessageUpdated(assistantMessage);
      return;
    }
    const editId = randomUUID();
    const editRequest: FileEditRequest = {
      id: editId,
      targetId: fileContext.targetId,
      fileName: fileContext.name,
      filePath: fileContext.path,
      languageId: fileContext.languageId,
      originalContent: fileContext.content,
      proposedContent,
    };
    const editRecord: FileEditRecord = {
      id: editId,
      message: assistantMessage,
      request: editRequest,
      status: "pending",
    };
    this.fileEdits.set(editId, editRecord);
    assistantMessage.editId = editId;
    assistantMessage.content = "";
    assistantMessage.status = "complete";
    this.postMessageUpdated(assistantMessage);
    if (this.settingsProvider.getSettings().autoApplyEdits) {
      void this.applyFileEdit(editId);
    }
  }
  private async applyFileEdit(editId: string): Promise<void> {
    const editRecord = this.fileEdits.get(editId);
    if (!editRecord || editRecord.status !== "pending") {
      return;
    }
    editRecord.status = "applying";
    this.postMessageUpdated(editRecord.message);
    try {
      await this.fileEditHandler.applyFileEdit(editRecord.request);
      if (this.fileEdits.get(editId) !== editRecord) {
        return;
      }
      editRecord.status = "applied";
      this.postMessageUpdated(editRecord.message);
    } catch (error) {
      if (this.fileEdits.get(editId) !== editRecord) {
        return;
      }
      editRecord.status = "error";
      editRecord.error = getErrorMessage(error, "Could not apply the edit.");
      this.postMessageUpdated(editRecord.message);
    }
  }
  private discardFileEdit(editId: string): void {
    const editRecord = this.fileEdits.get(editId);
    if (
      !editRecord ||
      (editRecord.status !== "pending" && editRecord.status !== "error")
    ) {
      return;
    }
    editRecord.status = "discarded";
    delete editRecord.error;
    this.postMessageUpdated(editRecord.message);
  }
  private async openFileEditDiff(editId: string): Promise<void> {
    const editRecord = this.fileEdits.get(editId);
    if (
      !editRecord ||
      editRecord.status === "discarded" ||
      editRecord.status === "applying"
    ) {
      return;
    }
    try {
      await this.fileEditHandler.openFileEditDiff(editRecord.request);
    } catch (error) {
      this.showNotice(getErrorMessage(error, "Could not open the edit diff."), "error");
    }
  }
  private stopGeneration(): void {
    this.abortController?.abort();
  }
  private clearConversation(): void {
    this.cancelActiveRequest();
    this.messages = [];
    this.fileEdits.clear();
    this.post({ type: "conversationCleared" });
    this.notifySessionChanged();
  }
  private cancelActiveRequest(): void {
    const activeAbortController = this.abortController;
    this.abortController = undefined;
    activeAbortController?.abort();
  }
  private postHydrate(): void {
    this.post({
      type: "hydrate",
      session: this.createSession(),
      messages: this.messages.map((message) => this.createMessageView(message)),
    });
  }
  private postMessageUpdated(message: ChatMessageState): void {
    this.post({ type: "messageUpdated", message: this.createMessageView(message) });
  }
  private rejectPrompt(message: string): void {
    this.view?.postMessage({ type: "promptRejected", message });
  }
  private showNotice(message: string, severity: NoticeSeverity): void {
    this.view?.postMessage({ type: "notice", severity, message });
  }
  private post(message: ExtensionToWebviewMessage): void {
    this.view?.postMessage(message);
  }
  private createSession(): ChatSessionView {
    const settings = this.settingsProvider.getSettings();
    return {
      activeFile: this.activeFileProvider.getActiveFileSummary() ?? null,
      model: settings.model.trim(),
      baseUrl: settings.baseUrl.trim(),
      contextLength: settings.contextLength,
      isGenerating: this.abortController !== undefined,
    };
  }
  private createMessageView(message: ChatMessageState): ChatMessageView {
    const fileEdit = message.editId ? this.fileEdits.get(message.editId) : undefined;
    const proposedEdit: ProposedFileEditView | undefined = fileEdit
      ? {
          id: fileEdit.id,
          fileName: fileEdit.request.fileName,
          filePath: fileEdit.request.filePath,
          status: fileEdit.status,
          ...(fileEdit.error ? { error: fileEdit.error } : {}),
        }
      : undefined;
    return {
      id: message.id,
      role: message.role,
      content: message.content,
      status: message.status,
      mode: message.mode,
      ...(message.file ? { file: message.file } : {}),
      ...(message.model ? { model: message.model } : {}),
      ...(message.error ? { error: message.error } : {}),
      ...(proposedEdit ? { proposedEdit } : {}),
    };
  }
}
