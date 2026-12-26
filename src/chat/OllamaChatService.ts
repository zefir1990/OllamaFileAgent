import type { AgentSettingsProvider } from "../config/AgentSettings";
import type {
  OllamaChatClientFactory,
  OllamaModel,
} from "../ollama/OllamaClient";
import type { ChatPromptMode } from "../webview/ChatProtocol";
import type { ModelCatalog, PromptAnswerService } from "./AnswerService";
import type { FileContext } from "./FileContext";
import { buildChatMessages, buildFileEditMessages } from "./PromptBuilder";
export class OllamaChatService implements PromptAnswerService, ModelCatalog {
  constructor(
    private readonly settingsProvider: AgentSettingsProvider,
    private readonly clientFactory: OllamaChatClientFactory,
  ) {}
  async streamAnswer(
    fileContext: FileContext,
    prompt: string,
    mode: ChatPromptMode,
    onContent: (content: string) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const settings = this.settingsProvider.getSettings();
    const client = this.clientFactory(settings.baseUrl);
    const messages =
      mode === "edit"
        ? buildFileEditMessages(fileContext, prompt)
        : buildChatMessages(fileContext, prompt);
    await client.streamChat(
      {
        model: settings.model.trim(),
        messages,
        options: { num_ctx: settings.contextLength },
      },
      onContent,
      signal,
    );
  }
  async listAvailableModels(): Promise<readonly OllamaModel[]> {
    const settings = this.settingsProvider.getSettings();
    const client = this.clientFactory(settings.baseUrl);
    return client.listModels();
  }
}
