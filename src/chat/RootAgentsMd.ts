import type { FileContext } from "./FileContext";
export interface RootAgentsMdProvider {
  getRootAgentsMd(fileContext: FileContext): Promise<string | undefined>;
}
