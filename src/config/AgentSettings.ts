export const CONFIGURATION_SECTION = "ollamaFileAgent";
export const BASE_URL_SETTING = "baseUrl";
export const MODEL_SETTING = "model";
export const DEFAULT_BASE_URL = "http://localhost:11434";
export const DEFAULT_MODEL = "qwen3.5:2b";
export interface AgentSettings {
  readonly baseUrl: string;
  readonly model: string;
}
export interface AgentSettingsProvider {
  getSettings(): AgentSettings;
}
