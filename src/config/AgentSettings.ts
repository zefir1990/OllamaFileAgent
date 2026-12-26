export const CONFIGURATION_SECTION = "ollamaFileAgent";
export const BASE_URL_SETTING = "baseUrl";
export const MODEL_SETTING = "model";
export const CONTEXT_LENGTH_SETTING = "contextLength";
export const AUTO_APPLY_EDITS_SETTING = "autoApplyEdits";
export const DEFAULT_BASE_URL = "http://localhost:11434";
export const DEFAULT_MODEL = "qwen3.5:2b";
export const DEFAULT_CONTEXT_LENGTH = 8192;
export const MINIMUM_CONTEXT_LENGTH = 512;
export const DEFAULT_AUTO_APPLY_EDITS = false;
export interface AgentSettings {
  readonly baseUrl: string;
  readonly model: string;
  readonly contextLength: number;
  readonly autoApplyEdits: boolean;
}
export interface AgentSettingsProvider {
  getSettings(): AgentSettings;
}
export function normalizeContextLength(configuredContextLength: number): number {
  if (
    Number.isInteger(configuredContextLength) &&
    configuredContextLength >= MINIMUM_CONTEXT_LENGTH
  ) {
    return configuredContextLength;
  }
  return DEFAULT_CONTEXT_LENGTH;
}
