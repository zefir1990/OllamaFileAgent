import type { OllamaChatMessage } from "../ollama/OllamaClient";
import type { FileContext } from "./FileContext";
export const SYSTEM_PROMPT = [
  "You are a coding assistant inside Visual Studio Code.",
  "The user message contains the complete contents of the file currently open in the editor.",
  "Use that file as the primary context, answer the user's request directly, and state clearly when the file does not contain enough information.",
  "Format the answer as Markdown and wrap code in fenced code blocks with the correct language.",
].join(" ");
export function buildChatMessages(
  fileContext: FileContext,
  userPrompt: string,
): readonly OllamaChatMessage[] {
  return [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: buildUserContent(fileContext, userPrompt) },
  ];
}
function buildUserContent(fileContext: FileContext, userPrompt: string): string {
  return [
    `<open_file name="${escapeXmlAttribute(fileContext.name)}" path="${escapeXmlAttribute(fileContext.path)}" language="${escapeXmlAttribute(fileContext.languageId)}">`,
    fileContext.content,
    "</open_file>",
    "",
    "<user_request>",
    userPrompt.trim(),
    "</user_request>",
  ].join("\n");
}
function escapeXmlAttribute(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
