import { deepEqual, equal, ok } from "node:assert/strict";
import { describe, it } from "node:test";
import type { FileContext } from "../chat/FileContext";
import { OllamaChatService } from "../chat/OllamaChatService";
import {
  EDIT_SYSTEM_PROMPT,
  ROOT_AGENTS_MD_SYSTEM_PROMPT,
  SYSTEM_PROMPT,
} from "../chat/PromptBuilder";
import {
  createRecordingOllamaClient,
  FakeRootAgentsMdProvider,
  FakeSettingsProvider,
} from "./Helpers";
const fileContext: FileContext = {
  targetId: "file:///workspace/src/sample.ts",
  name: "sample.ts",
  path: "src/sample.ts",
  languageId: "typescript",
  content: "export const answer = 42;\n",
};
describe("OllamaChatService", () => {
  it("sends the configured model, context length, full file context, prompt, callback, and abort signal", async () => {
    const recorder = createRecordingOllamaClient();
    recorder.setStreamResult(["Answer ", "text"]);
    const settingsProvider = new FakeSettingsProvider({
      baseUrl: "http://localhost:11434/",
      model: "  qwen3.5:2b  ",
      contextLength: 16384,
      autoApplyEdits: false,
      useRootAgentsMd: false,
    });
    const chatService = new OllamaChatService(
      settingsProvider,
      recorder.clientFactory,
      new FakeRootAgentsMdProvider(),
    );
    const receivedDeltas: string[] = [];
    const abortController = new AbortController();
    await chatService.streamAnswer(
      fileContext,
      "  What does this file do?  ",
      "ask",
      (contentDelta) => receivedDeltas.push(contentDelta),
      abortController.signal,
    );
    deepEqual(recorder.factoryBaseUrls, ["http://localhost:11434/"]);
    deepEqual(recorder.deltas, ["Answer ", "text"]);
    deepEqual(receivedDeltas, ["Answer ", "text"]);
    equal(recorder.receivedSignal, abortController.signal);
    equal(recorder.requests.length, 1);
    const sentRequest = recorder.requests[0];
    ok(sentRequest);
    equal(sentRequest.model, "qwen3.5:2b");
    deepEqual(sentRequest.options, { num_ctx: 16384 });
    equal(sentRequest.messages.length, 2);
    deepEqual(sentRequest.messages[0], { role: "system", content: SYSTEM_PROMPT });
    const userMessage = sentRequest.messages[1];
    ok(userMessage);
    equal(userMessage.role, "user");
    ok(userMessage.content.includes(fileContext.content));
    ok(userMessage.content.endsWith("<user_request>\nWhat does this file do?\n</user_request>"));
  });
  it("creates the client from the current base URL for both answers and model listing", async () => {
    const recorder = createRecordingOllamaClient();
    recorder.listModelsResult = [{ name: "qwen3.5:2b" }];
    recorder.setStreamResult(["Done"]);
    const settingsProvider = new FakeSettingsProvider({
      baseUrl: "http://localhost:11434",
      model: "qwen3.5:2b",
      contextLength: 8192,
      autoApplyEdits: false,
      useRootAgentsMd: false,
    });
    const chatService = new OllamaChatService(
      settingsProvider,
      recorder.clientFactory,
      new FakeRootAgentsMdProvider(),
    );
    const models = await chatService.listAvailableModels();
    deepEqual(models, [{ name: "qwen3.5:2b" }]);
    settingsProvider.settings = {
      baseUrl: "http://192.168.1.20:11434",
      model: "mimo-v2.6:9b-q4_K_M",
      contextLength: 32768,
      autoApplyEdits: false,
      useRootAgentsMd: false,
    };
    await chatService.streamAnswer(fileContext, "Summarize", "ask", () => undefined);
    deepEqual(recorder.factoryBaseUrls, [
      "http://localhost:11434",
      "http://192.168.1.20:11434",
    ]);
    equal(recorder.requests[0]?.model, "mimo-v2.6:9b-q4_K_M");
    deepEqual(recorder.requests[0]?.options, { num_ctx: 32768 });
  });
  it("uses the file edit prompt for edit mode", async () => {
    const recorder = createRecordingOllamaClient();
    recorder.setStreamResult(["<updated_file>", "export const answer = 43;\n", "</updated_file>"]);
    const settingsProvider = new FakeSettingsProvider({
      baseUrl: "http://localhost:11434",
      model: "qwen3.5:2b",
      contextLength: 8192,
      autoApplyEdits: false,
      useRootAgentsMd: false,
    });
    const chatService = new OllamaChatService(
      settingsProvider,
      recorder.clientFactory,
      new FakeRootAgentsMdProvider(),
    );
    await chatService.streamAnswer(fileContext, "Change 42 to 43.", "edit", () => undefined);
    const sentRequest = recorder.requests[0];
    ok(sentRequest);
    deepEqual(sentRequest.messages[0], { role: "system", content: EDIT_SYSTEM_PROMPT });
    const userMessage = sentRequest.messages[1];
    ok(userMessage);
    ok(userMessage.content.includes("<edit_request>\nChange 42 to 43.\n</edit_request>"));
    equal(userMessage.content.includes("<user_request>"), false);
  });
  it("includes root AGENTS.md in the prompt when useRootAgentsMd is enabled", async () => {
    const recorder = createRecordingOllamaClient();
    recorder.setStreamResult(["Done"]);
    const settingsProvider = new FakeSettingsProvider({
      baseUrl: "http://localhost:11434",
      model: "qwen3.5:2b",
      contextLength: 8192,
      autoApplyEdits: false,
      useRootAgentsMd: true,
    });
    const rootAgentsMdProvider = new FakeRootAgentsMdProvider();
    rootAgentsMdProvider.rootAgentsMdContent = "Always use clean code.";
    const chatService = new OllamaChatService(
      settingsProvider,
      recorder.clientFactory,
      rootAgentsMdProvider,
    );
    await chatService.streamAnswer(fileContext, "Explain", "ask", () => undefined);
    deepEqual(rootAgentsMdProvider.requestedFileContexts, [fileContext]);
    const sentRequest = recorder.requests[0];
    ok(sentRequest);
    const systemMessage = sentRequest.messages[0];
    ok(systemMessage);
    ok(systemMessage.content.includes(SYSTEM_PROMPT));
    ok(systemMessage.content.includes(ROOT_AGENTS_MD_SYSTEM_PROMPT));
    ok(systemMessage.content.includes("<root_agents_md>\nAlways use clean code.\n</root_agents_md>"));
  });
  it("skips reading root AGENTS.md when useRootAgentsMd is disabled", async () => {
    const recorder = createRecordingOllamaClient();
    recorder.setStreamResult(["Done"]);
    const settingsProvider = new FakeSettingsProvider({
      baseUrl: "http://localhost:11434",
      model: "qwen3.5:2b",
      contextLength: 8192,
      autoApplyEdits: false,
      useRootAgentsMd: false,
    });
    const rootAgentsMdProvider = new FakeRootAgentsMdProvider();
    rootAgentsMdProvider.rootAgentsMdContent = "Always use clean code.";
    const chatService = new OllamaChatService(
      settingsProvider,
      recorder.clientFactory,
      rootAgentsMdProvider,
    );
    await chatService.streamAnswer(fileContext, "Explain", "ask", () => undefined);
    equal(rootAgentsMdProvider.requestedFileContexts.length, 0);
    const sentRequest = recorder.requests[0];
    ok(sentRequest);
    deepEqual(sentRequest.messages[0], { role: "system", content: SYSTEM_PROMPT });
  });
});
