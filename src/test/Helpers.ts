import type {
  ModelCatalog,
  PromptAnswerService,
} from "../chat/AnswerService";
import type { ChatViewChannel } from "../chat/ChatController";
import type { FileEditHandler, FileEditRequest } from "../chat/FileEditHandler";
import {
  summarizeFileContext,
  type ActiveFileProvider,
  type FileContext,
  type FileSummary,
} from "../chat/FileContext";
import type {
  AgentSettings,
  AgentSettingsProvider,
} from "../config/AgentSettings";
import type { RootAgentsMdProvider } from "../chat/RootAgentsMd";
import type {
  OllamaChatClientFactory,
  OllamaChatRequest,
  OllamaModel,
} from "../ollama/OllamaClient";
import type {
  ChatPromptMode,
  ExtensionToWebviewMessage,
  WebviewToExtensionMessage,
} from "../webview/ChatProtocol";
export async function flushAsyncWork(): Promise<void> {
  await new Promise<void>((resolve) => {
    setImmediate(resolve);
  });
}
export class FakeSettingsProvider implements AgentSettingsProvider {
  settings: AgentSettings;
  constructor(settings: AgentSettings) {
    this.settings = settings;
  }
  getSettings(): AgentSettings {
    return this.settings;
  }
}
export class FakeRootAgentsMdProvider implements RootAgentsMdProvider {
  rootAgentsMdContent: string | undefined;
  readonly requestedFileContexts: FileContext[] = [];
  async getRootAgentsMd(fileContext: FileContext): Promise<string | undefined> {
    this.requestedFileContexts.push(fileContext);
    return this.rootAgentsMdContent;
  }
}
export class FakeActiveFileProvider implements ActiveFileProvider {
  fileContext: FileContext | undefined;
  constructor(fileContext: FileContext | undefined) {
    this.fileContext = fileContext;
  }
  getActiveFileContext(): FileContext | undefined {
    return this.fileContext;
  }
  getActiveFileSummary(): FileSummary | undefined {
    return this.fileContext ? summarizeFileContext(this.fileContext) : undefined;
  }
}
export interface AnswerRequest {
  readonly fileContext: FileContext;
  readonly prompt: string;
  readonly mode: ChatPromptMode;
  readonly onContent: (content: string) => void;
  readonly signal?: AbortSignal;
}
export class ControllableAnswerService implements PromptAnswerService, ModelCatalog {
  readonly requests: AnswerRequest[] = [];
  availableModels: readonly OllamaModel[] = [];
  listModelsError: unknown;
  private pendingCompletion:
    | { readonly resolve: () => void; readonly reject: (reason?: unknown) => void }
    | undefined;
  streamAnswer(
    fileContext: FileContext,
    prompt: string,
    mode: ChatPromptMode,
    onContent: (content: string) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const request: AnswerRequest = {
        fileContext,
        prompt,
        mode,
        onContent,
        ...(signal ? { signal } : {}),
      };
      this.requests.push(request);
      this.pendingCompletion = { resolve, reject };
      signal?.addEventListener(
        "abort",
        () => {
          const abortError = new Error("The operation was aborted.");
          abortError.name = "AbortError";
          reject(abortError);
        },
        { once: true },
      );
    });
  }
  emitDelta(contentDelta: string): void {
    const latestRequest = this.requests[this.requests.length - 1];
    latestRequest?.onContent(contentDelta);
  }
  complete(): void {
    const pendingCompletion = this.pendingCompletion;
    this.pendingCompletion = undefined;
    pendingCompletion?.resolve();
  }
  fail(error: unknown): void {
    const pendingCompletion = this.pendingCompletion;
    this.pendingCompletion = undefined;
    pendingCompletion?.reject(error);
  }
  async listAvailableModels(): Promise<readonly OllamaModel[]> {
    if (this.listModelsError !== undefined) {
      throw this.listModelsError;
    }
    return this.availableModels;
  }
}
export class FakeFileEditHandler implements FileEditHandler {
  readonly appliedEdits: FileEditRequest[] = [];
  readonly diffRequests: FileEditRequest[] = [];
  applyError: unknown;
  diffError: unknown;
  async applyFileEdit(request: FileEditRequest): Promise<void> {
    if (this.applyError !== undefined) {
      throw this.applyError;
    }
    this.appliedEdits.push(request);
  }
  async openFileEditDiff(request: FileEditRequest): Promise<void> {
    if (this.diffError !== undefined) {
      throw this.diffError;
    }
    this.diffRequests.push(request);
  }
}
export class RecordingChatView implements ChatViewChannel {
  readonly messages: ExtensionToWebviewMessage[] = [];
  postMessage(message: ExtensionToWebviewMessage): void {
    this.messages.push(message);
  }
  ofType<TType extends ExtensionToWebviewMessage["type"]>(
    type: TType,
  ): Extract<ExtensionToWebviewMessage, { readonly type: TType }>[] {
    return this.messages.filter(
      (message): message is Extract<ExtensionToWebviewMessage, { readonly type: TType }> =>
        message.type === type,
    );
  }
}
export interface RecordingOllamaClient {
  readonly clientFactory: OllamaChatClientFactory;
  readonly factoryBaseUrls: string[];
  readonly requests: OllamaChatRequest[];
  readonly deltas: string[];
  receivedSignal: AbortSignal | undefined;
  listModelsResult: readonly OllamaModel[];
  listModelsError: unknown;
  streamChatError: unknown;
  setStreamResult(contentChunks: readonly string[]): void;
}
export function createRecordingOllamaClient(): RecordingOllamaClient {
  const factoryBaseUrls: string[] = [];
  const requests: OllamaChatRequest[] = [];
  const deltas: string[] = [];
  let contentChunks: readonly string[] = [];
  const recordingClient: RecordingOllamaClient = {
    factoryBaseUrls,
    requests,
    deltas,
    receivedSignal: undefined,
    listModelsResult: [],
    listModelsError: undefined,
    streamChatError: undefined,
    setStreamResult(nextContentChunks: readonly string[]): void {
      contentChunks = nextContentChunks;
    },
    clientFactory(baseUrl: string) {
      factoryBaseUrls.push(baseUrl);
      return {
        async listModels() {
          if (recordingClient.listModelsError !== undefined) {
            throw recordingClient.listModelsError;
          }
          return recordingClient.listModelsResult;
        },
        async streamChat(request, onContent, signal) {
          recordingClient.requests.push(request);
          recordingClient.receivedSignal = signal;
          if (recordingClient.streamChatError !== undefined) {
            throw recordingClient.streamChatError;
          }
          for (const contentChunk of contentChunks) {
            recordingClient.deltas.push(contentChunk);
            onContent(contentChunk);
          }
        },
      };
    },
  };
  return recordingClient;
}
export function createValidWebviewMessages(): readonly WebviewToExtensionMessage[] {
  return [
    { type: "ready" },
    { type: "sendPrompt", prompt: "Explain this file", mode: "ask" },
    { type: "sendPrompt", prompt: "Add error handling", mode: "edit" },
    { type: "stopGeneration" },
    { type: "clearConversation" },
    { type: "applyFileEdit", editId: "edit-1" },
    { type: "discardFileEdit", editId: "edit-1" },
    { type: "openFileEditDiff", editId: "edit-1" },
    { type: "selectModel" },
    { type: "openSettings" },
    { type: "openExternal", url: "https://example.com" },
  ];
}
