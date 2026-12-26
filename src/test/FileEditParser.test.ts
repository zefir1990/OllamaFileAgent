import { equal, throws } from "node:assert/strict";
import { describe, it } from "node:test";
import {
  extractUpdatedFileContent,
  FileEditParseError,
} from "../chat/FileEditParser";
describe("extractUpdatedFileContent", () => {
  it("extracts the complete file from updated_file tags and keeps original line endings", () => {
    const originalContent = "const first = 1;\r\nconst second = 2;\r\n";
    const rawResponse =
      "<updated_file>\nconst first = 1;\r\nconst second = 3;\r\n</updated_file>";
    equal(
      extractUpdatedFileContent(rawResponse, originalContent),
      "const first = 1;\r\nconst second = 3;\r\n",
    );
  });
  it("preserves the absence of a trailing newline and supports LF files", () => {
    const originalContent = "const value = 1;";
    const rawResponse = "<updated_file>\nconst value = 2;\n</updated_file>";
    equal(extractUpdatedFileContent(rawResponse, originalContent), "const value = 2;");
  });
  it("normalizes extra trailing blank lines to the original file ending", () => {
    const rawResponse = "<updated_file>\nline one\nline two\n\n</updated_file>";
    equal(
      extractUpdatedFileContent(rawResponse, "line one\nline two\n"),
      "line one\nline two\n",
    );
    equal(
      extractUpdatedFileContent(rawResponse, "line one\nline two\n\n"),
      "line one\nline two\n\n",
    );
  });
  it("strips a wrapping Markdown code fence inside updated_file tags", () => {
    const originalContent = "export const value = 1;\n";
    const rawResponse =
      '<updated_file>\n```typescript\nexport const value = 2;\n```\n</updated_file>';
    equal(
      extractUpdatedFileContent(rawResponse, originalContent),
      "export const value = 2;\n",
    );
  });
  it("falls back to the largest fenced code block when tags are missing", () => {
    const originalContent = "const value = 1;\n";
    const rawResponse = [
      "Small example:",
      "```typescript",
      "const tiny = 0;",
      "```",
      "Updated file:",
      "```typescript",
      "const value = 2;",
      "const extra = 3;",
      "```",
    ].join("\n");
    equal(
      extractUpdatedFileContent(rawResponse, originalContent),
      "const value = 2;\nconst extra = 3;\n",
    );
  });
  it("falls back to raw non-empty content when there are no tags or fences", () => {
    const originalContent = "const value = 1;\n";
    equal(
      extractUpdatedFileContent("\nconst value = 2;\n", originalContent),
      "const value = 2;\n",
    );
  });
  it("preserves internal code fences in file content", () => {
    const originalContent = "# Title\n\n```js\nconst value = 1;\n```\n";
    const rawResponse = [
      "<updated_file>",
      "# Title",
      "",
      "```js",
      "const value = 2;",
      "```",
      "</updated_file>",
    ].join("\n");
    equal(
      extractUpdatedFileContent(rawResponse, originalContent),
      "# Title\n\n```js\nconst value = 2;\n```\n",
    );
  });
  it("does not strip multiple code fences in Markdown file content", () => {
    const markdownContent = [
      "```js",
      "const first = 1;",
      "```",
      "",
      "Some text.",
      "",
      "```js",
      "const second = 2;",
      "```",
      "",
    ].join("\n");
    const rawResponse = `<updated_file>\n${markdownContent}</updated_file>`;
    equal(extractUpdatedFileContent(rawResponse, markdownContent), markdownContent);
  });
  it("rejects incomplete tag pairs, empty updates, and empty responses", () => {
    const originalContent = "const value = 1;\n";
    throws(
      () =>
        extractUpdatedFileContent(
          "<updated_file>\nconst value = 2;\n",
          originalContent,
        ),
      (error: unknown) =>
        error instanceof FileEditParseError &&
        error.message === "Ollama returned an incomplete updated file.",
    );
    throws(
      () =>
        extractUpdatedFileContent(
          "<updated_file>\n   \n</updated_file>",
          originalContent,
        ),
      (error: unknown) =>
        error instanceof FileEditParseError &&
        error.message === "Ollama returned an empty updated file.",
    );
    throws(
      () => extractUpdatedFileContent("   \n", originalContent),
      (error: unknown) =>
        error instanceof FileEditParseError &&
        error.message === "Ollama returned an empty updated file.",
    );
  });
});
