import type { FileSummary } from "../chat/FileContext";
export type ChatMessageRole = "user" | "assistant";
export type ChatMessageStatus = "complete" | "streaming" | "stopped" | "error";
export type ChatPromptMode = "ask" | "edit";
export type NoticeSeverity = "info" | "error";
export type ProposedFileEditStatus =
  | "pending"
  | "applying"
  | "applied"
  | "discarded"
  | "error";
export interface ProposedFileEditView {
  readonly id: string;
  readonly fileName: string;
  readonly filePath: string;
  readonly status: ProposedFileEditStatus;
  readonly error?: string;
}
export interface ChatMessageView {
  readonly id: string;
  readonly role: ChatMessageRole;
  readonly content: string;
  readonly status: ChatMessageStatus;
  readonly mode: ChatPromptMode;
  readonly file?: FileSummary;
  readonly model?: string;
  readonly error?: string;
  readonly proposedEdit?: ProposedFileEditView;
}
export interface ChatSessionView {
  readonly activeFile: FileSummary | null;
  readonly model: string;
  readonly baseUrl: string;
  readonly contextLength: number;
  readonly isGenerating: boolean;
}
export type ExtensionToWebviewMessage =
  | {
      readonly type: "hydrate";
      readonly session: ChatSessionView;
      readonly messages: readonly ChatMessageView[];
    }
  | { readonly type: "sessionChanged"; readonly session: ChatSessionView }
  | { readonly type: "messageAdded"; readonly message: ChatMessageView }
  | {
      readonly type: "messageDelta";
      readonly messageId: string;
      readonly contentDelta: string;
    }
  | { readonly type: "messageUpdated"; readonly message: ChatMessageView }
  | { readonly type: "conversationCleared" }
  | { readonly type: "promptRejected"; readonly message: string }
  | {
      readonly type: "notice";
      readonly severity: NoticeSeverity;
      readonly message: string;
    }
  | { readonly type: "focusPrompt" };
export type WebviewToExtensionMessage =
  | { readonly type: "ready" }
  | {
      readonly type: "sendPrompt";
      readonly prompt: string;
      readonly mode: ChatPromptMode;
    }
  | { readonly type: "stopGeneration" }
  | { readonly type: "clearConversation" }
  | { readonly type: "applyFileEdit"; readonly editId: string }
  | { readonly type: "discardFileEdit"; readonly editId: string }
  | { readonly type: "openFileEditDiff"; readonly editId: string }
  | { readonly type: "selectModel" }
  | { readonly type: "openSettings" }
  | { readonly type: "openExternal"; readonly url: string };
export function isWebviewToExtensionMessage(
  value: unknown,
): value is WebviewToExtensionMessage {
  if (typeof value !== "object" || value === null || !("type" in value)) {
    return false;
  }
  const candidate = value as {
    readonly type?: unknown;
    readonly prompt?: unknown;
    readonly mode?: unknown;
    readonly url?: unknown;
    readonly editId?: unknown;
  };
  switch (candidate.type) {
    case "ready":
    case "stopGeneration":
    case "clearConversation":
    case "selectModel":
    case "openSettings":
      return true;
    case "sendPrompt":
      return (
        typeof candidate.prompt === "string" &&
        (candidate.mode === "ask" || candidate.mode === "edit")
      );
    case "applyFileEdit":
    case "discardFileEdit":
    case "openFileEditDiff":
      return typeof candidate.editId === "string";
    case "openExternal":
      return typeof candidate.url === "string";
    default:
      return false;
  }
}
