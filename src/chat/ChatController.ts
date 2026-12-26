import { randomUUID } from "node:crypto";
import type { AgentSettingsProvider } from "../config/AgentSettings";
import { isAbortError } from "../shared/AbortError";
import { getErrorMessage } from "../shared/ErrorMessage";
import type {
  ChatMessageRole,
  ChatMessageStatus,
  ChatMessageView,
  ChatSessionView,
  ExtensionToWebviewMessage,
  NoticeSeverity,
  WebviewToExtensionMessage,
} from "../webview/ChatProtocol";
import type { PromptAnswerService } from "./AnswerService";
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
  readonly file?: FileSummary;
  readonly model?: string;
  content: string;
  status: ChatMessageStatus;
  error?: string;
}
export class ChatController {
  private view: ChatViewChannel | undefined;
  private messages: ChatMessageState[] = [];
  private abortController: AbortController | undefined;
  constructor(
    private readonly answerService: PromptAnswerService,
    private readonly activeFileProvider: ActiveFileProvider,
    private readonly settingsProvider: AgentSettingsProvider,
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
      }
    }
  }
  processMessage(message: WebviewToExtensionMessage): void {
    switch (message.type) {
      case "ready":
        this.postHydrate();
        return;
      case "sendPrompt":
        this.submitPrompt(message.prompt);
        return;
      case "stopGeneration":
        this.stopGeneration();
        return;
      case "clearConversation":
        this.clearConversation();
        return;
      default:
        return;
    }
  }
  submitPrompt(rawPrompt: string): void {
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
    void this.generateAnswer(prompt, fileContext, modelName);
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
    this.view = undefined;
  }
  private async generateAnswer(
    prompt: string,
    fileContext: FileContext,
    modelName: string,
  ): Promise<void> {
    const requestAbortController = new AbortController();
    this.abortController = requestAbortController;
    const userMessage: ChatMessageState = {
      id: randomUUID(),
      role: "user",
      content: prompt,
      status: "complete",
      file: summarizeFileContext(fileContext),
    };
    const assistantMessage: ChatMessageState = {
      id: randomUUID(),
      role: "assistant",
      content: "",
      status: "streaming",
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
        (contentDelta) => {
          if (this.abortController !== requestAbortController) {
            return;
          }
          assistantMessage.content += contentDelta;
          this.post({
            type: "messageDelta",
            messageId: assistantMessage.id,
            contentDelta,
          });
        },
        requestAbortController.signal,
      );
      if (this.abortController !== requestAbortController) {
        return;
      }
      assistantMessage.status = "complete";
      this.post({ type: "messageUpdated", message: this.createMessageView(assistantMessage) });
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
      this.post({ type: "messageUpdated", message: this.createMessageView(assistantMessage) });
    } finally {
      if (this.abortController === requestAbortController) {
        this.abortController = undefined;
        this.notifySessionChanged();
      }
    }
  }
  private stopGeneration(): void {
    this.abortController?.abort();
  }
  private clearConversation(): void {
    this.cancelActiveRequest();
    this.messages = [];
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
    return {
      id: message.id,
      role: message.role,
      content: message.content,
      status: message.status,
      ...(message.file ? { file: message.file } : {}),
      ...(message.model ? { model: message.model } : {}),
      ...(message.error ? { error: message.error } : {}),
    };
  }
}
