import { deepEqual, equal, ok } from "node:assert/strict";
import { describe, it } from "node:test";
import type { FileContext } from "../chat/FileContext";
import { buildChatMessages, SYSTEM_PROMPT } from "../chat/PromptBuilder";
describe("buildChatMessages", () => {
  it("includes the complete file contents, file metadata, and the trimmed prompt", () => {
    const fileContext: FileContext = {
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
