export class FileEditParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FileEditParseError";
  }
}
const UPDATED_FILE_TAG_PATTERN = /<updated_file[^>]*>([\s\S]*?)<\/updated_file>/i;
const ANY_UPDATED_FILE_TAG_PATTERN = /<\/?updated_file\b/i;
const FENCED_BLOCK_PATTERN = /```[^\n]*\n([\s\S]*?)```/g;
export function extractUpdatedFileContent(
  rawResponse: string,
  originalFileContent: string,
): string {
  const normalizedResponse = rawResponse.replace(/\r\n?/g, "\n");
  const tagMatch = UPDATED_FILE_TAG_PATTERN.exec(normalizedResponse);
  let proposedContent: string;
  if (tagMatch) {
    proposedContent = removeSingleEdgeNewlines(tagMatch[1] ?? "");
    proposedContent = stripWrappingCodeFence(proposedContent);
  } else if (ANY_UPDATED_FILE_TAG_PATTERN.test(normalizedResponse)) {
    throw new FileEditParseError("Ollama returned an incomplete updated file.");
  } else {
    const fencedContent = extractLargestFencedBlock(normalizedResponse);
    if (fencedContent !== undefined) {
      proposedContent = removeSingleEdgeNewlines(fencedContent);
    } else {
      proposedContent = normalizedResponse.replace(/^\n+|\n+$/g, "");
    }
  }
  if (proposedContent.trim().length === 0) {
    throw new FileEditParseError("Ollama returned an empty updated file.");
  }
  return matchOriginalLineEndings(proposedContent, originalFileContent);
}
function removeSingleEdgeNewlines(content: string): string {
  let trimmedContent = content;
  if (trimmedContent.startsWith("\n")) {
    trimmedContent = trimmedContent.slice(1);
  }
  if (trimmedContent.endsWith("\n")) {
    trimmedContent = trimmedContent.slice(0, -1);
  }
  return trimmedContent;
}
function stripWrappingCodeFence(content: string): string {
  const trimmedContent = content.trim();
  if (!trimmedContent.startsWith("```") || !trimmedContent.endsWith("```")) {
    return content;
  }
  const fenceLineCount = trimmedContent
    .split("\n")
    .filter((line) => line.trim().startsWith("```")).length;
  if (fenceLineCount !== 2) {
    return content;
  }
  const fenceMatch = /^```[^\n]*\n([\s\S]*?)\n```$/.exec(trimmedContent);
  return fenceMatch ? (fenceMatch[1] ?? "") : content;
}
function extractLargestFencedBlock(response: string): string | undefined {
  let largestBlock: string | undefined;
  FENCED_BLOCK_PATTERN.lastIndex = 0;
  let match = FENCED_BLOCK_PATTERN.exec(response);
  while (match !== null) {
    const blockContent = match[1] ?? "";
    if (largestBlock === undefined || blockContent.length > largestBlock.length) {
      largestBlock = blockContent;
    }
    match = FENCED_BLOCK_PATTERN.exec(response);
  }
  return largestBlock;
}
function matchOriginalLineEndings(proposedContent: string, originalFileContent: string): string {
  const lineEnding = originalFileContent.includes("\r\n") ? "\r\n" : "\n";
  const originalTrailingNewlines = (
    originalFileContent.match(/(?:\r?\n)+$/)?.[0] ?? ""
  ).replace(/\r\n/g, "\n").replace(/\n/g, lineEnding);
  const contentWithoutTrailingNewlines = proposedContent.replace(/\n+$/, "");
  return `${contentWithoutTrailingNewlines.replace(/\n/g, lineEnding)}${originalTrailingNewlines}`;
}
