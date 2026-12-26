import {
  commands,
  Range,
  Uri,
  window,
  workspace,
  WorkspaceEdit,
  type Disposable,
  type TextDocument,
  type TextDocumentContentProvider,
} from "vscode";
import type { FileEditHandler, FileEditRequest } from "../chat/FileEditHandler";
const EDIT_PREVIEW_SCHEME = "ollama-file-agent-edit-preview";
export class FileEditService implements FileEditHandler, Disposable {
  private readonly previewContents = new Map<string, string>();
  private readonly previewProviderDisposable: Disposable;
  constructor() {
    const previewProvider: TextDocumentContentProvider = {
      provideTextDocumentContent: (uri: Uri): string =>
        this.previewContents.get(uri.toString()) ?? "",
    };
    this.previewProviderDisposable = workspace.registerTextDocumentContentProvider(
      EDIT_PREVIEW_SCHEME,
      previewProvider,
    );
  }
  async applyFileEdit(request: FileEditRequest): Promise<void> {
    const targetUri = Uri.parse(request.targetId);
    const targetDocument = await this.resolveTargetDocument(targetUri, request.targetId);
    if (targetDocument.getText() !== request.originalContent) {
      throw new Error(
        "The file changed after this edit was proposed. Send the prompt again to get a fresh edit.",
      );
    }
    const workspaceEdit = new WorkspaceEdit();
    const fullRange = new Range(
      targetDocument.positionAt(0),
      targetDocument.positionAt(targetDocument.getText().length),
    );
    workspaceEdit.replace(targetDocument.uri, fullRange, request.proposedContent);
    const applied = await workspace.applyEdit(workspaceEdit);
    if (!applied) {
      throw new Error("VS Code could not apply the edit.");
    }
    const isVisible = window.visibleTextEditors.some(
      (editor) => editor.document.uri.toString() === request.targetId,
    );
    if (!isVisible) {
      await window.showTextDocument(targetDocument, {
        preview: false,
        preserveFocus: true,
      });
    }
  }
  async openFileEditDiff(request: FileEditRequest): Promise<void> {
    const previewUri = Uri.from({
      scheme: EDIT_PREVIEW_SCHEME,
      path: `/${request.id}/${request.fileName}`,
    });
    this.previewContents.set(previewUri.toString(), request.proposedContent);
    const targetUri = Uri.parse(request.targetId);
    await commands.executeCommand(
      "vscode.diff",
      targetUri,
      previewUri,
      `${request.fileName}: Current ↔ Proposed`,
    );
  }
  dispose(): void {
    this.previewProviderDisposable.dispose();
    this.previewContents.clear();
  }
  private async resolveTargetDocument(
    targetUri: Uri,
    targetId: string,
  ): Promise<TextDocument> {
    const openDocument = workspace.textDocuments.find(
      (document) => document.uri.toString() === targetId,
    );
    if (openDocument) {
      return openDocument;
    }
    if (targetUri.scheme !== "file") {
      throw new Error(
        "The file is no longer open, so this proposed edit cannot be applied.",
      );
    }
    try {
      return await workspace.openTextDocument(targetUri);
    } catch {
      throw new Error(`Could not open ${targetUri.fsPath} to apply the edit.`);
    }
  }
}
