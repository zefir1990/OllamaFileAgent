import { Uri, workspace } from "vscode";
import type { FileContext } from "../chat/FileContext";
import type { RootAgentsMdProvider } from "../chat/RootAgentsMd";
export const ROOT_AGENTS_MD_FILE_NAME = "AGENTS.md";
export class WorkspaceRootAgentsMdProvider implements RootAgentsMdProvider {
  async getRootAgentsMd(fileContext: FileContext): Promise<string | undefined> {
    let documentUri: Uri;
    try {
      documentUri = Uri.parse(fileContext.targetId);
    } catch {
      return undefined;
    }
    if (!documentUri.scheme || documentUri.scheme === "untitled") {
      return undefined;
    }
    const workspaceFolder = workspace.getWorkspaceFolder(documentUri);
    if (!workspaceFolder) {
      return undefined;
    }
    const agentsMdUri = Uri.joinPath(workspaceFolder.uri, ROOT_AGENTS_MD_FILE_NAME);
    try {
      const agentsMdBytes = await workspace.fs.readFile(agentsMdUri);
      return new TextDecoder().decode(agentsMdBytes);
    } catch {
      return undefined;
    }
  }
}
