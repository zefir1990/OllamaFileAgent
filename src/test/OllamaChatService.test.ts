import { deepEqual, equal, ok } from "node:assert/strict";
import { describe, it } from "node:test";
import type { FileContext } from "../chat/FileContext";
import { OllamaChatService } from "../chat/OllamaChatService";
import { SYSTEM_PROMPT } from "../chat/PromptBuilder";
import {
  createRecordingOllamaClient,
  FakeSettingsProvider,
} from "./Helpers";
const fileContext: FileContext = {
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
    });
    const chatService = new OllamaChatService(settingsProvider, recorder.clientFactory);
    const receivedDeltas: string[] = [];
    const abortController = new AbortController();
    await chatService.streamAnswer(
      fileContext,
      "  What does this file do?  ",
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
    });
    const chatService = new OllamaChatService(settingsProvider, recorder.clientFactory);
    const models = await chatService.listAvailableModels();
    deepEqual(models, [{ name: "qwen3.5:2b" }]);
    settingsProvider.settings = {
      baseUrl: "http://192.168.1.20:11434",
      model: "mimo-v2.6:9b-q4_K_M",
      contextLength: 32768,
    };
    await chatService.streamAnswer(fileContext, "Summarize", () => undefined);
    deepEqual(recorder.factoryBaseUrls, [
      "http://localhost:11434",
      "http://192.168.1.20:11434",
    ]);
    equal(recorder.requests[0]?.model, "mimo-v2.6:9b-q4_K_M");
    deepEqual(recorder.requests[0]?.options, { num_ctx: 32768 });
  });
});
