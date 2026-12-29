import { ConfigurationTarget, window, workspace } from "vscode";
import {
  AUTO_APPLY_EDITS_SETTING,
  BASE_URL_SETTING,
  CONFIGURATION_SECTION,
  CONTEXT_LENGTH_SETTING,
  DEFAULT_AUTO_APPLY_EDITS,
  DEFAULT_BASE_URL,
  DEFAULT_CONTEXT_LENGTH,
  DEFAULT_MODEL,
  DEFAULT_USE_ROOT_AGENTS_MD,
  MODEL_SETTING,
  normalizeContextLength,
  USE_ROOT_AGENTS_MD_SETTING,
  type AgentSettings,
  type AgentSettingsProvider,
} from "./AgentSettings";
export class ConfigurationService implements AgentSettingsProvider {
  getSettings(): AgentSettings {
    const configuration = workspace.getConfiguration(CONFIGURATION_SECTION);
    const configuredBaseUrl = configuration.get<string>(BASE_URL_SETTING, DEFAULT_BASE_URL).trim();
    const configuredModel = configuration.get<string>(MODEL_SETTING, DEFAULT_MODEL).trim();
    const configuredContextLength = configuration.get<number>(
      CONTEXT_LENGTH_SETTING,
      DEFAULT_CONTEXT_LENGTH,
    );
    const configuredAutoApplyEdits = configuration.get<boolean>(
      AUTO_APPLY_EDITS_SETTING,
      DEFAULT_AUTO_APPLY_EDITS,
    );
    const configuredUseRootAgentsMd = configuration.get<boolean>(
      USE_ROOT_AGENTS_MD_SETTING,
      DEFAULT_USE_ROOT_AGENTS_MD,
    );
    return {
      baseUrl: configuredBaseUrl.length > 0 ? configuredBaseUrl : DEFAULT_BASE_URL,
      model: configuredModel,
      contextLength: normalizeContextLength(configuredContextLength),
      autoApplyEdits: configuredAutoApplyEdits === true,
      useRootAgentsMd: configuredUseRootAgentsMd === true,
    };
  }
  async setModel(modelName: string): Promise<void> {
    const scopeUri = window.activeTextEditor?.document.uri ?? workspace.workspaceFolders?.[0]?.uri;
    const scopedConfiguration = workspace.getConfiguration(CONFIGURATION_SECTION, scopeUri ?? null);
    const inspection = scopedConfiguration.inspect<string>(MODEL_SETTING);
    if (
      inspection?.workspaceFolderValue !== undefined &&
      scopeUri &&
      workspace.getWorkspaceFolder(scopeUri)
    ) {
      await scopedConfiguration.update(
        MODEL_SETTING,
        modelName,
        ConfigurationTarget.WorkspaceFolder,
      );
      return;
    }
    if (inspection?.workspaceValue !== undefined) {
      await scopedConfiguration.update(MODEL_SETTING, modelName, ConfigurationTarget.Workspace);
      return;
    }
    await workspace
      .getConfiguration(CONFIGURATION_SECTION)
      .update(MODEL_SETTING, modelName, ConfigurationTarget.Global);
  }
}
