import { basename } from "node:path";
import {
  commands,
  env,
  Uri,
  window,
  workspace,
  type ExtensionContext,
} from "vscode";
import { ChatController } from "./chat/ChatController";
import { OllamaChatService } from "./chat/OllamaChatService";
import { CONFIGURATION_SECTION } from "./config/AgentSettings";
import { ConfigurationService } from "./config/ConfigurationService";
import { OllamaHttpClient } from "./ollama/OllamaClient";
import { ActiveDocumentTracker } from "./vscode/ActiveDocumentTracker";
import { ChatPanel } from "./vscode/ChatPanel";
import { ModelSelectionService } from "./vscode/ModelSelectionService";
export function activate(context: ExtensionContext): void {
  const configurationService = new ConfigurationService();
  const activeDocumentTracker = new ActiveDocumentTracker();
  const chatService = new OllamaChatService(
    configurationService,
    (baseUrl) => new OllamaHttpClient(baseUrl),
  );
  const chatController = new ChatController(
    chatService,
    activeDocumentTracker,
    configurationService,
  );
  const modelSelectionService = new ModelSelectionService(chatService, configurationService);
  const chatPanel = new ChatPanel({
    extensionUri: context.extensionUri,
    controller: chatController,
    actions: {
      selectModel: () => modelSelectionService.selectModel(),
      openSettings: async () => {
        await commands.executeCommand(
          "workbench.action.openSettings",
          `@ext:${context.extension.id}`,
        );
      },
      openExternal: (url) => openExternalUrl(url),
    },
  });
  context.subscriptions.push(
    activeDocumentTracker,
    chatController,
    chatPanel,
    activeDocumentTracker.onDidChange(() => chatController.notifySessionChanged()),
    workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration(CONFIGURATION_SECTION)) {
        chatController.notifySessionChanged();
      }
    }),
    commands.registerCommand("ollamaFileAgent.openChat", () => {
      chatPanel.show(true);
    }),
    commands.registerCommand("ollamaFileAgent.askAboutActiveFile", async () => {
      await askAboutActiveFile(activeDocumentTracker, chatPanel, chatController);
    }),
    commands.registerCommand("ollamaFileAgent.selectModel", async () => {
      await modelSelectionService.selectModel();
    }),
  );
}
async function askAboutActiveFile(
  activeDocumentTracker: ActiveDocumentTracker,
  chatPanel: ChatPanel,
  chatController: ChatController,
): Promise<void> {
  const activeDocument = activeDocumentTracker.getActiveDocument();
  if (!activeDocument) {
    void window.showWarningMessage("Open a file in the editor before asking Ollama about it.");
    return;
  }
  chatPanel.show(false);
  const fileName = basename(activeDocument.fileName) || activeDocument.fileName;
  const prompt = await window.showInputBox({
    title: "Ollama File Agent",
    prompt: `Ask about ${fileName}`,
    placeHolder: "What would you like to know about this file?",
    ignoreFocusOut: true,
  });
  if (prompt && prompt.trim().length > 0) {
    chatController.submitPrompt(prompt);
  }
}
async function openExternalUrl(rawUrl: string): Promise<void> {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    return;
  }
  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    return;
  }
  await env.openExternal(Uri.parse(parsedUrl.toString()));
}
export function deactivate(): void {}
