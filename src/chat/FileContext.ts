export interface FileContext {
  readonly targetId: string;
  readonly name: string;
  readonly path: string;
  readonly languageId: string;
  readonly content: string;
}
export interface FileSummary {
  readonly name: string;
  readonly path: string;
  readonly languageId: string;
}
export interface ActiveFileProvider {
  getActiveFileContext(): FileContext | undefined;
  getActiveFileSummary(): FileSummary | undefined;
}
export function summarizeFileContext(fileContext: FileContext): FileSummary {
  return {
    name: fileContext.name,
    path: fileContext.path,
    languageId: fileContext.languageId,
  };
}
