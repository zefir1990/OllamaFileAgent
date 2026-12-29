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
export const ROOT_AGENTS_MD_SYSTEM_PROMPT = [
  "The project root AGENTS.md file below contains additional instructions for this project.",
  "Follow those instructions while answering the user's request.",
].join(" ");
export function buildChatMessages(
  fileContext: FileContext,
  userPrompt: string,
  rootAgentsMdContent?: string,
): readonly OllamaChatMessage[] {
  return buildMessages(
    fileContext,
    userPrompt,
    SYSTEM_PROMPT,
    "user_request",
    rootAgentsMdContent,
  );
}
export function buildFileEditMessages(
  fileContext: FileContext,
  userPrompt: string,
  rootAgentsMdContent?: string,
): readonly OllamaChatMessage[] {
  return buildMessages(
    fileContext,
    userPrompt,
    EDIT_SYSTEM_PROMPT,
    "edit_request",
    rootAgentsMdContent,
  );
}
function buildMessages(
  fileContext: FileContext,
  userPrompt: string,
  systemPrompt: string,
  requestTag: string,
  rootAgentsMdContent?: string,
): readonly OllamaChatMessage[] {
  return [
    { role: "system", content: buildSystemContent(systemPrompt, rootAgentsMdContent) },
    { role: "user", content: buildUserContent(fileContext, userPrompt, requestTag) },
  ];
}
function buildSystemContent(
  systemPrompt: string,
  rootAgentsMdContent?: string,
): string {
  const trimmedRootAgentsMd = rootAgentsMdContent?.trim();
  if (!trimmedRootAgentsMd) {
    return systemPrompt;
  }
  return [
    systemPrompt,
    ROOT_AGENTS_MD_SYSTEM_PROMPT,
    `<root_agents_md>\n${trimmedRootAgentsMd}\n</root_agents_md>`,
  ].join("\n\n");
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
