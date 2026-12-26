import { basename } from "node:path";
import {
  EventEmitter,
  window,
  workspace,
  type Disposable,
  type TextDocument,
} from "vscode";
import type {
  ActiveFileProvider,
  FileContext,
  FileSummary,
} from "../chat/FileContext";
export class ActiveDocumentTracker implements ActiveFileProvider, Disposable {
  private readonly changeEmitter = new EventEmitter<TextDocument | undefined>();
  private readonly disposables: Disposable[];
  private trackedDocument: TextDocument | undefined;
  readonly onDidChange = this.changeEmitter.event;
  constructor() {
    this.trackedDocument = window.activeTextEditor?.document;
    this.disposables = [
      window.onDidChangeActiveTextEditor((editor) => {
        if (editor) {
          this.setTrackedDocument(editor.document);
        }
      }),
      workspace.onDidCloseTextDocument((closedDocument) => {
        if (closedDocument !== this.trackedDocument) {
          return;
        }
        this.setTrackedDocument(this.findFallbackDocument(closedDocument));
      }),
    ];
  }
  getActiveDocument(): TextDocument | undefined {
    if (this.trackedDocument?.isClosed) {
      this.setTrackedDocument(undefined);
    }
    return this.trackedDocument;
  }
  getActiveFileContext(): FileContext | undefined {
    const document = this.getActiveDocument();
    if (!document) {
      return undefined;
    }
    return {
      ...this.describeDocument(document),
      targetId: document.uri.toString(),
      content: document.getText(),
    };
  }
  getActiveFileSummary(): FileSummary | undefined {
    const document = this.getActiveDocument();
    return document ? this.describeDocument(document) : undefined;
  }
  dispose(): void {
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
    this.changeEmitter.dispose();
    this.trackedDocument = undefined;
  }
  private findFallbackDocument(closedDocument: TextDocument): TextDocument | undefined {
    const activeDocument = window.activeTextEditor?.document;
    if (activeDocument && activeDocument !== closedDocument && !activeDocument.isClosed) {
      return activeDocument;
    }
    return window.visibleTextEditors.find(
      (editor) => editor.document !== closedDocument && !editor.document.isClosed,
    )?.document;
  }
  private setTrackedDocument(document: TextDocument | undefined): void {
    if (this.trackedDocument === document) {
      return;
    }
    this.trackedDocument = document;
    this.changeEmitter.fire(document);
  }
  private describeDocument(document: TextDocument): FileSummary {
    const fileName = basename(document.fileName) || document.fileName;
    const documentPath =
      document.uri.scheme === "file" || document.uri.scheme === "untitled"
        ? workspace.asRelativePath(document.uri, false)
        : document.uri.toString();
    return { name: fileName, path: documentPath, languageId: document.languageId };
  }
}
