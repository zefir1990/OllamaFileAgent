import type { OllamaModel } from "../ollama/OllamaClient";
import type { FileContext } from "./FileContext";
export interface PromptAnswerService {
  streamAnswer(
    fileContext: FileContext,
    prompt: string,
    onContent: (content: string) => void,
    signal?: AbortSignal,
  ): Promise<void>;
}
export interface ModelCatalog {
  listAvailableModels(): Promise<readonly OllamaModel[]>;
}
