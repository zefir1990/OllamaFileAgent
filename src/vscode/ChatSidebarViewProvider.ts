import {
  commands,
  Uri,
  window,
  type CancellationToken,
  type Disposable,
  type WebviewView,
  type WebviewViewProvider,
  type WebviewViewResolveContext,
} from "vscode";
import type { ChatController, ChatViewChannel } from "../chat/ChatController";
import { getErrorMessage } from "../shared/ErrorMessage";
import {
  isWebviewToExtensionMessage,
  type ExtensionToWebviewMessage,
  type WebviewToExtensionMessage,
} from "../webview/ChatProtocol";
import { createChatWebviewHtml } from "./ChatViewHtml";
export const CHAT_VIEW_ID = "ollamaFileAgent.chatView";
export interface ChatSidebarActions {
  selectModel(): Promise<void> | void;
  openSettings(): Promise<void> | void;
  openExternal(url: string): Promise<void> | void;
}
export interface ChatSidebarViewProviderOptions {
  readonly extensionUri: Uri;
  readonly controller: ChatController;
  readonly actions: ChatSidebarActions;
}
interface ActiveView {
  readonly webviewView: WebviewView;
  readonly channel: ChatViewChannel;
  readonly disposables: Disposable[];
}
export class ChatSidebarViewProvider implements WebviewViewProvider, Disposable {
  private activeView: ActiveView | undefined;
  private webviewReady = false;
  private focusPromptWhenReady = false;
  constructor(private readonly options: ChatSidebarViewProviderOptions) {}
  resolveWebviewView(
    webviewView: WebviewView,
    _context: WebviewViewResolveContext,
    _token: CancellationToken,
  ): void {
    if (this.activeView) {
      this.releaseView(this.activeView);
    }
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [Uri.joinPath(this.options.extensionUri, "media")],
    };
    webviewView.webview.html = createChatWebviewHtml(
      webviewView.webview,
      this.options.extensionUri,
    );
    const channel: ChatViewChannel = {
      postMessage: (message: ExtensionToWebviewMessage) => {
        void webviewView.webview.postMessage(message);
      },
    };
    const activeView: ActiveView = { webviewView, channel, disposables: [] };
    this.activeView = activeView;
    this.webviewReady = false;
    this.options.controller.attachView(channel);
    activeView.disposables.push(
      webviewView.webview.onDidReceiveMessage((rawMessage: unknown) => {
        void this.handleWebviewMessage(activeView, rawMessage);
      }),
      webviewView.onDidDispose(() => this.handleViewDisposed(activeView)),
    );
  }
  async show(focusPrompt: boolean): Promise<void> {
    try {
      await commands.executeCommand(`${CHAT_VIEW_ID}.focus`);
    } catch (error) {
      void window.showErrorMessage(getErrorMessage(error));
      return;
    }
    if (!focusPrompt) {
      return;
    }
    if (this.webviewReady && this.activeView) {
      this.activeView.channel.postMessage({ type: "focusPrompt" });
    } else {
      this.focusPromptWhenReady = true;
    }
  }
  dispose(): void {
    if (this.activeView) {
      this.releaseView(this.activeView);
    }
  }
  private async handleWebviewMessage(
    activeView: ActiveView,
    rawMessage: unknown,
  ): Promise<void> {
    if (this.activeView !== activeView || !isWebviewToExtensionMessage(rawMessage)) {
      return;
    }
    try {
      await this.dispatchWebviewMessage(activeView, rawMessage);
    } catch (error) {
      void window.showErrorMessage(getErrorMessage(error));
    }
  }
  private async dispatchWebviewMessage(
    activeView: ActiveView,
    message: WebviewToExtensionMessage,
  ): Promise<void> {
    switch (message.type) {
      case "selectModel":
        await this.options.actions.selectModel();
        return;
      case "openSettings":
        await this.options.actions.openSettings();
        return;
      case "openExternal":
        await this.options.actions.openExternal(message.url);
        return;
      case "ready":
        this.webviewReady = true;
        this.options.controller.processMessage(message);
        if (this.focusPromptWhenReady) {
          this.focusPromptWhenReady = false;
          activeView.channel.postMessage({ type: "focusPrompt" });
        }
        return;
      default:
        this.options.controller.processMessage(message);
    }
  }
  private handleViewDisposed(activeView: ActiveView): void {
    if (this.activeView !== activeView) {
      return;
    }
    this.releaseView(activeView);
  }
  private releaseView(activeView: ActiveView): void {
    this.activeView = undefined;
    this.webviewReady = false;
    this.focusPromptWhenReady = false;
    this.options.controller.detachView(activeView.channel);
    for (const disposable of activeView.disposables) {
      disposable.dispose();
    }
  }
}
