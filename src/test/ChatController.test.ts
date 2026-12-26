import { deepEqual, equal, ok } from "node:assert/strict";
import { describe, it } from "node:test";
import { ChatController } from "../chat/ChatController";
import {
  summarizeFileContext,
  type FileContext,
} from "../chat/FileContext";
import type { AgentSettings } from "../config/AgentSettings";
import {
  ControllableAnswerService,
  FakeActiveFileProvider,
  FakeSettingsProvider,
  flushAsyncWork,
  RecordingChatView,
} from "./Helpers";
const sampleFile: FileContext = {
  name: "sample.ts",
  path: "src/sample.ts",
  languageId: "typescript",
  content: "export const answer = 42;\n",
};
const otherFile: FileContext = {
  name: "notes.md",
  path: "docs/notes.md",
  languageId: "markdown",
  content: "# Notes\n",
};
const defaultSettings: AgentSettings = {
  baseUrl: "http://localhost:11434",
  model: "qwen3.5:2b",
  contextLength: 8192,
};
interface ControllerFixture {
  readonly answerService: ControllableAnswerService;
  readonly fileProvider: FakeActiveFileProvider;
  readonly settingsProvider: FakeSettingsProvider;
  readonly controller: ChatController;
  readonly view: RecordingChatView;
}
function createFixture(
  initialFile: FileContext | null = sampleFile,
  initialSettings: AgentSettings = defaultSettings,
): ControllerFixture {
  const answerService = new ControllableAnswerService();
  const fileProvider = new FakeActiveFileProvider(initialFile ?? undefined);
  const settingsProvider = new FakeSettingsProvider(initialSettings);
  const controller = new ChatController(answerService, fileProvider, settingsProvider);
  const view = new RecordingChatView();
  controller.attachView(view);
  return { answerService, fileProvider, settingsProvider, controller, view };
}
describe("ChatController", () => {
  it("hydrates the webview with the current session and no messages", () => {
    const fixture = createFixture();
    fixture.controller.processMessage({ type: "ready" });
    const hydrateMessages = fixture.view.ofType("hydrate");
    equal(hydrateMessages.length, 1);
    const hydrateMessage = hydrateMessages[0];
    ok(hydrateMessage);
    deepEqual(hydrateMessage.session, {
      activeFile: summarizeFileContext(sampleFile),
      model: "qwen3.5:2b",
      baseUrl: "http://localhost:11434",
      contextLength: 8192,
      isGenerating: false,
    });
    deepEqual(hydrateMessage.messages, []);
    const noFileFixture = createFixture(null, {
      baseUrl: "http://localhost:11434",
      model: "mimo-v2.6:9b-q4_K_M",
      contextLength: 16384,
    });
    noFileFixture.controller.processMessage({ type: "ready" });
    const noFileHydrate = noFileFixture.view.ofType("hydrate")[0];
    ok(noFileHydrate);
    equal(noFileHydrate.session.activeFile, null);
    equal(noFileHydrate.session.model, "mimo-v2.6:9b-q4_K_M");
    equal(noFileHydrate.session.contextLength, 16384);
  });
  it("rejects prompts when no file is open, the prompt is blank, or no model is configured", () => {
    const noFileFixture = createFixture(null);
    noFileFixture.controller.submitPrompt("Explain this file");
    equal(noFileFixture.answerService.requests.length, 0);
    const noFileRejection = noFileFixture.view.ofType("promptRejected")[0];
    ok(noFileRejection);
    equal(noFileRejection.message, "Open a file in the editor before sending a prompt.");
    const blankPromptFixture = createFixture();
    blankPromptFixture.controller.submitPrompt("   ");
    equal(blankPromptFixture.answerService.requests.length, 0);
    const blankRejection = blankPromptFixture.view.ofType("promptRejected")[0];
    ok(blankRejection);
    equal(blankRejection.message, "Enter a prompt before sending.");
    const noModelFixture = createFixture(sampleFile, {
      baseUrl: "http://localhost:11434",
      model: "   ",
      contextLength: 8192,
    });
    noModelFixture.controller.submitPrompt("Explain this file");
    equal(noModelFixture.answerService.requests.length, 0);
    const noModelRejection = noModelFixture.view.ofType("promptRejected")[0];
    ok(noModelRejection);
    ok(noModelRejection.message.includes("No Ollama model is configured"));
  });
  it("streams an answer built from the active file and prompt, then marks it complete", async () => {
    const fixture = createFixture();
    fixture.controller.submitPrompt("  What does this file do?  ");
    equal(fixture.answerService.requests.length, 1);
    const request = fixture.answerService.requests[0];
    ok(request);
    deepEqual(request.fileContext, sampleFile);
    equal(request.prompt, "What does this file do?");
    ok(request.signal);
    const addedMessages = fixture.view.ofType("messageAdded");
    equal(addedMessages.length, 2);
    const userMessage = addedMessages[0]?.message;
    const assistantMessage = addedMessages[1]?.message;
    ok(userMessage);
    ok(assistantMessage);
    equal(userMessage.role, "user");
    equal(userMessage.content, "What does this file do?");
    equal(userMessage.status, "complete");
    deepEqual(userMessage.file, summarizeFileContext(sampleFile));
    equal(assistantMessage.role, "assistant");
    equal(assistantMessage.status, "streaming");
    equal(assistantMessage.model, "qwen3.5:2b");
    equal(assistantMessage.content, "");
    const generatingSession = fixture.view.ofType("sessionChanged")[0];
    ok(generatingSession);
    equal(generatingSession.session.isGenerating, true);
    fixture.answerService.emitDelta("This file ");
    fixture.answerService.emitDelta("exports 42.");
    deepEqual(fixture.view.ofType("messageDelta"), [
      {
        type: "messageDelta",
        messageId: assistantMessage.id,
        contentDelta: "This file ",
      },
      {
        type: "messageDelta",
        messageId: assistantMessage.id,
        contentDelta: "exports 42.",
      },
    ]);
    fixture.answerService.complete();
    await flushAsyncWork();
    const updatedMessages = fixture.view.ofType("messageUpdated");
    equal(updatedMessages.length, 1);
    const updatedMessage = updatedMessages[0]?.message;
    ok(updatedMessage);
    equal(updatedMessage.id, assistantMessage.id);
    equal(updatedMessage.status, "complete");
    equal(updatedMessage.content, "This file exports 42.");
    const sessionEvents = fixture.view.ofType("sessionChanged");
    const lastSession = sessionEvents[sessionEvents.length - 1];
    ok(lastSession);
    equal(lastSession.session.isGenerating, false);
  });
  it("marks the assistant message as failed with the error text", async () => {
    const fixture = createFixture();
    fixture.controller.submitPrompt("Explain this file");
    fixture.answerService.emitDelta("Partial answer");
    fixture.answerService.fail(new Error("Ollama error: model not found"));
    await flushAsyncWork();
    const updatedMessage = fixture.view.ofType("messageUpdated")[0]?.message;
    ok(updatedMessage);
    equal(updatedMessage.status, "error");
    equal(updatedMessage.content, "Partial answer");
    equal(updatedMessage.error, "Ollama error: model not found");
    const sessionEvents = fixture.view.ofType("sessionChanged");
    const lastSession = sessionEvents[sessionEvents.length - 1];
    ok(lastSession);
    equal(lastSession.session.isGenerating, false);
  });
  it("stops generation on request while keeping the partial answer", async () => {
    const fixture = createFixture();
    fixture.controller.submitPrompt("Explain this file");
    fixture.answerService.emitDelta("Partial answer");
    fixture.controller.processMessage({ type: "stopGeneration" });
    await flushAsyncWork();
    const request = fixture.answerService.requests[0];
    ok(request);
    equal(request.signal?.aborted, true);
    const updatedMessage = fixture.view.ofType("messageUpdated")[0]?.message;
    ok(updatedMessage);
    equal(updatedMessage.status, "stopped");
    equal(updatedMessage.content, "Partial answer");
    const sessionEvents = fixture.view.ofType("sessionChanged");
    const lastSession = sessionEvents[sessionEvents.length - 1];
    ok(lastSession);
    equal(lastSession.session.isGenerating, false);
    fixture.controller.submitPrompt("Second question");
    equal(fixture.answerService.requests.length, 2);
  });
  it("ignores a new prompt while an answer is being generated", () => {
    const fixture = createFixture();
    fixture.controller.submitPrompt("First question");
    fixture.controller.submitPrompt("Second question");
    equal(fixture.answerService.requests.length, 1);
    const notice = fixture.view.ofType("notice")[0];
    ok(notice);
    equal(notice.severity, "info");
    ok(notice.message.includes("Wait for the current answer"));
    equal(fixture.view.ofType("messageAdded").length, 2);
  });
  it("clears the conversation and cancels the active request without late updates", async () => {
    const fixture = createFixture();
    fixture.controller.submitPrompt("Explain this file");
    fixture.answerService.emitDelta("Partial answer");
    fixture.controller.processMessage({ type: "clearConversation" });
    await flushAsyncWork();
    const request = fixture.answerService.requests[0];
    ok(request);
    equal(request.signal?.aborted, true);
    const clearIndex = fixture.view.messages.findIndex(
      (message) => message.type === "conversationCleared",
    );
    ok(clearIndex >= 0);
    const eventsAfterClear = fixture.view.messages.slice(clearIndex + 1);
    equal(
      eventsAfterClear.filter(
        (message) =>
          message.type === "messageAdded" ||
          message.type === "messageUpdated" ||
          message.type === "messageDelta",
      ).length,
      0,
    );
    const sessionAfterClear = eventsAfterClear.find(
      (message) => message.type === "sessionChanged",
    );
    ok(sessionAfterClear && sessionAfterClear.type === "sessionChanged");
    equal(sessionAfterClear.session.isGenerating, false);
    fixture.controller.processMessage({ type: "ready" });
    const hydrateMessages = fixture.view.ofType("hydrate");
    const lastHydrate = hydrateMessages[hydrateMessages.length - 1];
    ok(lastHydrate);
    deepEqual(lastHydrate.messages, []);
  });
  it("marks an in-flight answer as stopped when the view is detached and restores it on reattach", async () => {
    const fixture = createFixture();
    fixture.controller.submitPrompt("Explain this file");
    fixture.answerService.emitDelta("Partial answer");
    fixture.controller.detachView(fixture.view);
    await flushAsyncWork();
    const request = fixture.answerService.requests[0];
    ok(request);
    equal(request.signal?.aborted, true);
    const reopenedView = new RecordingChatView();
    fixture.controller.attachView(reopenedView);
    fixture.controller.processMessage({ type: "ready" });
    const hydrateMessage = reopenedView.ofType("hydrate")[0];
    ok(hydrateMessage);
    equal(hydrateMessage.messages.length, 2);
    const assistantMessage = hydrateMessage.messages[1];
    ok(assistantMessage);
    equal(assistantMessage.status, "stopped");
    equal(assistantMessage.content, "Partial answer");
    equal(hydrateMessage.session.isGenerating, false);
  });
  it("pushes session updates when the active file or settings change", () => {
    const fixture = createFixture();
    fixture.fileProvider.fileContext = otherFile;
    fixture.settingsProvider.settings = {
      baseUrl: "http://192.168.1.20:11434",
      model: "mimo-v2.6:9b-q4_K_M",
      contextLength: 16384,
    };
    fixture.controller.notifySessionChanged();
    const sessionEvent = fixture.view.ofType("sessionChanged")[0];
    ok(sessionEvent);
    deepEqual(sessionEvent.session, {
      activeFile: summarizeFileContext(otherFile),
      model: "mimo-v2.6:9b-q4_K_M",
      baseUrl: "http://192.168.1.20:11434",
      contextLength: 16384,
      isGenerating: false,
    });
  });
  it("aborts the active request when disposed", async () => {
    const fixture = createFixture();
    fixture.controller.submitPrompt("Explain this file");
    fixture.controller.dispose();
    await flushAsyncWork();
    const request = fixture.answerService.requests[0];
    ok(request);
    equal(request.signal?.aborted, true);
  });
});
