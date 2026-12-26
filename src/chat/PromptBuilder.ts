import type { OllamaChatMessage } from "../ollama/OllamaClient";
import type { FileContext } from "./FileContext";
export const SYSTEM_PROMPT = [
  "You are a coding assistant inside Visual Studio Code.",
  "The user message contains the complete contents of the file currently open in the editor.",
  "Use that file as the primary context, answer the user's request directly, and state clearly when the file does not contain enough information.",
  "Format the answer as Markdown and wrap code in fenced code blocks with the correct language.",
].join(" ");
export const EDIT_SYSTEM_PROMPT = [
  "You are a precise coding assistant inside Visual Studio Code.",
  "The user message contains the complete contents of the file currently open in the editor and a request to change that file.",
  "Rewrite the entire file so it satisfies the request while preserving unrelated code, style, and behavior.",
  "Return only the complete updated file wrapped exactly in <updated_file> and </updated_file> tags.",
  "Do not put Markdown code fences inside the tags and do not include explanations, notes, or text outside the tags.",
  "If the request requires no change, return the original file unchanged inside the tags.",
].join(" ");
export function buildChatMessages(
  fileContext: FileContext,
  userPrompt: string,
): readonly OllamaChatMessage[] {
  return buildMessages(fileContext, userPrompt, SYSTEM_PROMPT, "user_request");
}
export function buildFileEditMessages(
  fileContext: FileContext,
  userPrompt: string,
): readonly OllamaChatMessage[] {
  return buildMessages(fileContext, userPrompt, EDIT_SYSTEM_PROMPT, "edit_request");
}
function buildMessages(
  fileContext: FileContext,
  userPrompt: string,
  systemPrompt: string,
  requestTag: string,
): readonly OllamaChatMessage[] {
  return [
    { role: "system", content: systemPrompt },
    { role: "user", content: buildUserContent(fileContext, userPrompt, requestTag) },
  ];
}
function buildUserContent(
  fileContext: FileContext,
  userPrompt: string,
  requestTag: string,
): string {
  return [
    `<open_file name="${escapeXmlAttribute(fileContext.name)}" path="${escapeXmlAttribute(fileContext.path)}" language="${escapeXmlAttribute(fileContext.languageId)}">`,
    fileContext.content,
    "</open_file>",
    "",
    `<${requestTag}>`,
    userPrompt.trim(),
    `</${requestTag}>`,
  ].join("\n");
}
function escapeXmlAttribute(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
