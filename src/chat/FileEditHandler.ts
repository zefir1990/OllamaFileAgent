export interface FileEditRequest {
  readonly id: string;
  readonly targetId: string;
  readonly fileName: string;
  readonly filePath: string;
  readonly languageId: string;
  readonly originalContent: string;
  readonly proposedContent: string;
}
export interface FileEditHandler {
  applyFileEdit(request: FileEditRequest): Promise<void>;
  openFileEditDiff(request: FileEditRequest): Promise<void>;
}
