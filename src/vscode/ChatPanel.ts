import {
  Uri,
  ViewColumn,
  window,
  type Disposable,
  type WebviewPanel,
} from "vscode";
import type { ChatController, ChatViewChannel } from "../chat/ChatController";
import { getErrorMessage } from "../shared/ErrorMessage";
import {
  isWebviewToExtensionMessage,
  type ExtensionToWebviewMessage,
  type WebviewToExtensionMessage,
} from "../webview/ChatProtocol";
import { createChatWebviewHtml } from "./ChatViewHtml";
export interface ChatPanelActions {
  selectModel(): Promise<void> | void;
  openSettings(): Promise<void> | void;
  openExternal(url: string): Promise<void> | void;
}
export interface ChatPanelOptions {
  readonly extensionUri: Uri;
  readonly controller: ChatController;
  readonly actions: ChatPanelActions;
}
interface ActivePanel {
  readonly panel: WebviewPanel;
  readonly channel: ChatViewChannel;
  readonly disposables: Disposable[];
}
export class ChatPanel implements Disposable {
  private activePanel: ActivePanel | undefined;
  private focusPromptOnReady = false;
  constructor(private readonly options: ChatPanelOptions) {}
  show(focusPrompt: boolean): void {
    if (this.activePanel) {
      this.activePanel.panel.reveal(undefined, false);
      if (focusPrompt) {
        this.activePanel.channel.postMessage({ type: "focusPrompt" });
      }
      return;
    }
    const panel = window.createWebviewPanel(
      "ollamaFileAgent.chat",
      "Ollama File Agent",
      { viewColumn: ViewColumn.Beside, preserveFocus: false },
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [Uri.joinPath(this.options.extensionUri, "media")],
      },
    );
    panel.iconPath = Uri.joinPath(this.options.extensionUri, "media", "icon.svg");
    panel.webview.html = createChatWebviewHtml(panel.webview, this.options.extensionUri);
    const channel: ChatViewChannel = {
      postMessage: (message: ExtensionToWebviewMessage) => {
        void panel.webview.postMessage(message);
      },
    };
    const activePanel: ActivePanel = { panel, channel, disposables: [] };
    this.activePanel = activePanel;
    this.focusPromptOnReady = focusPrompt;
    this.options.controller.attachView(channel);
    activePanel.disposables.push(
      panel.webview.onDidReceiveMessage((rawMessage: unknown) => {
        void this.handleWebviewMessage(activePanel, rawMessage);
      }),
      panel.onDidDispose(() => this.handlePanelDisposed(activePanel)),
    );
  }
  dispose(): void {
    if (!this.activePanel) {
      return;
    }
    const panel = this.activePanel.panel;
    this.handlePanelDisposed(this.activePanel);
    panel.dispose();
  }
  private async handleWebviewMessage(
    activePanel: ActivePanel,
    rawMessage: unknown,
  ): Promise<void> {
    if (this.activePanel !== activePanel || !isWebviewToExtensionMessage(rawMessage)) {
      return;
    }
    try {
      await this.dispatchWebviewMessage(activePanel, rawMessage);
    } catch (error) {
      void window.showErrorMessage(getErrorMessage(error));
    }
  }
  private async dispatchWebviewMessage(
    activePanel: ActivePanel,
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
        this.options.controller.processMessage(message);
        if (this.focusPromptOnReady) {
          this.focusPromptOnReady = false;
          activePanel.channel.postMessage({ type: "focusPrompt" });
        }
        return;
      default:
        this.options.controller.processMessage(message);
    }
  }
  private handlePanelDisposed(activePanel: ActivePanel): void {
    if (this.activePanel !== activePanel) {
      return;
    }
    this.activePanel = undefined;
    this.focusPromptOnReady = false;
    this.options.controller.detachView(activePanel.channel);
    for (const disposable of activePanel.disposables) {
      disposable.dispose();
    }
  }
}
