import { window, type QuickPickItem } from "vscode";
import type { ModelCatalog } from "../chat/AnswerService";
import type { ConfigurationService } from "../config/ConfigurationService";
import type { OllamaModel } from "../ollama/OllamaClient";
import { getErrorMessage } from "../shared/ErrorMessage";
interface ModelQuickPickItem extends QuickPickItem {
  readonly modelName: string;
}
export class ModelSelectionService {
  constructor(
    private readonly modelCatalog: ModelCatalog,
    private readonly configurationService: ConfigurationService,
  ) {}
  async selectModel(): Promise<void> {
    let availableModels: readonly OllamaModel[];
    try {
      availableModels = await this.modelCatalog.listAvailableModels();
    } catch (error) {
      void window.showErrorMessage(
        `Could not load models from Ollama: ${getErrorMessage(error)}`,
      );
      return;
    }
    if (availableModels.length === 0) {
      void window.showWarningMessage(
        "Ollama has no installed models. Pull one first, for example: ollama pull qwen3.5:2b",
      );
      return;
    }
    const currentModel = this.configurationService.getSettings().model;
    const quickPickItems = this.createQuickPickItems(availableModels, currentModel);
    const selectedItem = await window.showQuickPick(quickPickItems, {
      title: "Ollama File Agent: Select Model",
      placeHolder:
        currentModel.length > 0
          ? `Current model: ${currentModel}`
          : "Select an Ollama model",
      matchOnDescription: true,
    });
    if (!selectedItem) {
      return;
    }
    try {
      await this.configurationService.setModel(selectedItem.modelName);
      window.setStatusBarMessage(
        `Ollama File Agent: model set to ${selectedItem.modelName}`,
        3000,
      );
    } catch (error) {
      void window.showErrorMessage(
        `Could not save the selected model: ${getErrorMessage(error)}`,
      );
    }
  }
  private createQuickPickItems(
    availableModels: readonly OllamaModel[],
    currentModel: string,
  ): readonly ModelQuickPickItem[] {
    const quickPickItems: ModelQuickPickItem[] = [];
    const installedCurrentModel = availableModels.find(
      (model) => model.name === currentModel,
    );
    if (installedCurrentModel) {
      quickPickItems.push({
        label: installedCurrentModel.name,
        description: "Current model",
        modelName: installedCurrentModel.name,
      });
    } else if (currentModel.length > 0) {
      quickPickItems.push({
        label: currentModel,
        description: "Current model (not installed)",
        modelName: currentModel,
      });
    }
    for (const model of availableModels) {
      if (model.name === currentModel) {
        continue;
      }
      quickPickItems.push({ label: model.name, modelName: model.name });
    }
    return quickPickItems;
  }
}
