import { deepEqual, equal, ok } from "node:assert/strict";
import { describe, it } from "node:test";
import type { FileContext } from "../chat/FileContext";
import {
  buildChatMessages,
  buildFileEditMessages,
  EDIT_SYSTEM_PROMPT,
  ROOT_AGENTS_MD_SYSTEM_PROMPT,
  SYSTEM_PROMPT,
} from "../chat/PromptBuilder";
describe("buildChatMessages", () => {
  it("includes the complete file contents, file metadata, and the trimmed prompt", () => {
    const fileContext: FileContext = {
      targetId: "file:///workspace/src/hello.ts",
      name: 'hello "world".ts',
      path: "src/hello.ts",
      languageId: "typescript",
      content: 'const greeting = "hi";\n\nconsole.log(greeting);\n',
    };
    const messages = buildChatMessages(fileContext, '  Explain "this" file.  ');
    equal(messages.length, 2);
    const systemMessage = messages[0];
    const userMessage = messages[1];
    ok(systemMessage);
    ok(userMessage);
    deepEqual(systemMessage, { role: "system", content: SYSTEM_PROMPT });
    equal(userMessage.role, "user");
    ok(
      userMessage.content.startsWith(
        '<open_file name="hello &quot;world&quot;.ts" path="src/hello.ts" language="typescript">\n',
      ),
    );
    ok(userMessage.content.includes(fileContext.content));
    ok(
      userMessage.content.endsWith(
        `\n</open_file>\n\n<user_request>\nExplain "this" file.\n</user_request>`,
      ),
    );
  });
  it("keeps the whole large file and empty file contents intact", () => {
    const largeContent = Array.from(
      { length: 2000 },
      (_value, lineIndex) => `const line${lineIndex} = ${lineIndex};`,
    ).join("\n");
    const largeFileContext: FileContext = {
      targetId: "file:///workspace/large.ts",
      name: "large.ts",
      path: "large.ts",
      languageId: "typescript",
      content: largeContent,
    };
    const largeMessages = buildChatMessages(largeFileContext, "Summarize it");
    const largeUserMessage = largeMessages[1];
    ok(largeUserMessage);
    ok(largeUserMessage.content.includes(largeContent));
    const emptyFileContext: FileContext = {
      targetId: "file:///workspace/empty.txt",
      name: "empty.txt",
      path: "empty.txt",
      languageId: "plaintext",
      content: "",
    };
    const emptyMessages = buildChatMessages(emptyFileContext, "What is here?");
    const emptyUserMessage = emptyMessages[1];
    ok(emptyUserMessage);
    ok(
      emptyUserMessage.content.startsWith(
        '<open_file name="empty.txt" path="empty.txt" language="plaintext">\n\n</open_file>',
      ),
    );
  });
});
describe("root AGENTS.md prompt injection", () => {
  it("appends root AGENTS.md instructions to the system prompt in ask and edit modes", () => {
    const fileContext: FileContext = {
      targetId: "file:///workspace/src/sample.ts",
      name: "sample.ts",
      path: "src/sample.ts",
      languageId: "typescript",
      content: "export const answer = 42;\n",
    };
    const chatSystemMessage = buildChatMessages(fileContext, "Explain", "  Use tabs.  ")[0];
    const editSystemMessage = buildFileEditMessages(fileContext, "Rename", "Use tabs.")[0];
    ok(chatSystemMessage);
    ok(editSystemMessage);
    const expectedChatContent = [
      SYSTEM_PROMPT,
      ROOT_AGENTS_MD_SYSTEM_PROMPT,
      "<root_agents_md>\nUse tabs.\n</root_agents_md>",
    ].join("\n\n");
    deepEqual(chatSystemMessage, { role: "system", content: expectedChatContent });
    ok(editSystemMessage.content.startsWith(EDIT_SYSTEM_PROMPT));
    ok(editSystemMessage.content.endsWith("<root_agents_md>\nUse tabs.\n</root_agents_md>"));
  });
  it("ignores blank root AGENTS.md content", () => {
    const fileContext: FileContext = {
      targetId: "file:///workspace/src/sample.ts",
      name: "sample.ts",
      path: "src/sample.ts",
      languageId: "typescript",
      content: "export const answer = 42;\n",
    };
    const systemMessage = buildChatMessages(fileContext, "Explain", " \n\t ")[0];
    deepEqual(systemMessage, { role: "system", content: SYSTEM_PROMPT });
  });
});
describe("buildFileEditMessages", () => {
  it("uses the edit system prompt and wraps the full file and edit request", () => {
    const fileContext: FileContext = {
      targetId: "file:///workspace/src/sample.ts",
      name: "sample.ts",
      path: "src/sample.ts",
      languageId: "typescript",
      content: "export const answer = 42;\n",
    };
    const messages = buildFileEditMessages(fileContext, "  Change 42 to 43.  ");
    equal(messages.length, 2);
    const systemMessage = messages[0];
    const userMessage = messages[1];
    ok(systemMessage);
    ok(userMessage);
    deepEqual(systemMessage, { role: "system", content: EDIT_SYSTEM_PROMPT });
    ok(EDIT_SYSTEM_PROMPT.includes("<updated_file>"));
    ok(EDIT_SYSTEM_PROMPT.includes("</updated_file>"));
    equal(userMessage.role, "user");
    ok(
      userMessage.content.startsWith(
        '<open_file name="sample.ts" path="src/sample.ts" language="typescript">\n',
      ),
    );
    ok(userMessage.content.includes(fileContext.content));
    ok(
      userMessage.content.endsWith(
        "\n</open_file>\n\n<edit_request>\nChange 42 to 43.\n</edit_request>",
      ),
    );
    equal(userMessage.content.includes("<user_request>"), false);
  });
});
