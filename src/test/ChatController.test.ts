import { deepEqual, equal, ok } from "node:assert/strict";
import { describe, it } from "node:test";
import { ChatController } from "../chat/ChatController";
import {
  summarizeFileContext,
  type FileContext,
} from "../chat/FileContext";
import type { AgentSettings } from "../config/AgentSettings";
import type { ChatMessageView } from "../webview/ChatProtocol";
import {
  ControllableAnswerService,
  FakeActiveFileProvider,
  FakeFileEditHandler,
  FakeSettingsProvider,
  flushAsyncWork,
  RecordingChatView,
} from "./Helpers";
const sampleFile: FileContext = {
  targetId: "file:///workspace/src/sample.ts",
  name: "sample.ts",
  path: "src/sample.ts",
  languageId: "typescript",
  content: "export const answer = 42;\n",
};
const otherFile: FileContext = {
  targetId: "file:///workspace/docs/notes.md",
  name: "notes.md",
  path: "docs/notes.md",
  languageId: "markdown",
  content: "# Notes\n",
};
const defaultSettings: AgentSettings = {
  baseUrl: "http://localhost:11434",
  model: "qwen3.5:2b",
  contextLength: 8192,
  autoApplyEdits: false,
  useRootAgentsMd: false,
};
interface ControllerFixture {
  readonly answerService: ControllableAnswerService;
  readonly fileProvider: FakeActiveFileProvider;
  readonly settingsProvider: FakeSettingsProvider;
  readonly fileEditHandler: FakeFileEditHandler;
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
  const fileEditHandler = new FakeFileEditHandler();
  const controller = new ChatController(
    answerService,
    fileProvider,
    settingsProvider,
    fileEditHandler,
  );
  const view = new RecordingChatView();
  controller.attachView(view);
  return { answerService, fileProvider, settingsProvider, fileEditHandler, controller, view };
}
async function completeEditRequest(
  fixture: ControllerFixture,
  rawResponse: string,
  prompt = "Change 42 to 43.",
): Promise<ChatMessageView> {
  fixture.controller.processMessage({ type: "sendPrompt", prompt, mode: "edit" });
  fixture.answerService.emitDelta(rawResponse);
  fixture.answerService.complete();
  await flushAsyncWork();
  const updatedMessages = fixture.view
    .ofType("messageUpdated")
    .map((event) => event.message)
    .reverse();
  const proposedMessage = updatedMessages.find(
    (message) => message.proposedEdit !== undefined,
  );
  ok(proposedMessage);
  return proposedMessage;
}
function findLatestEditMessage(fixture: ControllerFixture): ChatMessageView | undefined {
  return fixture.view
    .ofType("messageUpdated")
    .map((event) => event.message)
    .reverse()
    .find((message) => message.proposedEdit !== undefined);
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
      autoApplyEdits: false,
      useRootAgentsMd: false,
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
      autoApplyEdits: false,
      useRootAgentsMd: false,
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
    equal(request.mode, "ask");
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
      autoApplyEdits: false,
      useRootAgentsMd: false,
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
  it("proposes a file edit without streaming raw content into the chat, then applies it", async () => {
    const fixture = createFixture();
    const proposedMessage = await completeEditRequest(
      fixture,
      "<updated_file>\nexport const answer = 43;\n</updated_file>",
    );
    const editView = proposedMessage.proposedEdit;
    ok(editView);
    equal(editView.status, "pending");
    equal(editView.fileName, "sample.ts");
    equal(editView.filePath, "src/sample.ts");
    equal(proposedMessage.content, "");
    equal(proposedMessage.status, "complete");
    equal(proposedMessage.mode, "edit");
    equal(fixture.answerService.requests[0]?.mode, "edit");
    equal(fixture.view.ofType("messageDelta").length, 0);
    equal(fixture.fileEditHandler.appliedEdits.length, 0);
    const addedMessages = fixture.view.ofType("messageAdded");
    equal(addedMessages[0]?.message.mode, "edit");
    equal(addedMessages[1]?.message.mode, "edit");
    fixture.controller.processMessage({ type: "applyFileEdit", editId: editView.id });
    const applyingMessage = findLatestEditMessage(fixture);
    ok(applyingMessage?.proposedEdit);
    equal(applyingMessage.proposedEdit.status, "applying");
    await flushAsyncWork();
    const appliedMessage = findLatestEditMessage(fixture);
    ok(appliedMessage?.proposedEdit);
    equal(appliedMessage.proposedEdit.status, "applied");
    equal(appliedMessage.proposedEdit.error, undefined);
    equal(fixture.fileEditHandler.appliedEdits.length, 1);
    const appliedEdit = fixture.fileEditHandler.appliedEdits[0];
    ok(appliedEdit);
    equal(appliedEdit.id, editView.id);
    equal(appliedEdit.targetId, sampleFile.targetId);
    equal(appliedEdit.fileName, "sample.ts");
    equal(appliedEdit.filePath, "src/sample.ts");
    equal(appliedEdit.languageId, "typescript");
    equal(appliedEdit.originalContent, sampleFile.content);
    equal(appliedEdit.proposedContent, "export const answer = 43;\n");
  });
  it("applies a proposed edit automatically when autoApplyEdits is enabled", async () => {
    const fixture = createFixture(sampleFile, {
      ...defaultSettings,
      autoApplyEdits: true,
    });
    const proposedMessage = await completeEditRequest(
      fixture,
      "<updated_file>\nexport const answer = 43;\n</updated_file>",
    );
    const editView = proposedMessage.proposedEdit;
    ok(editView);
    equal(editView.status, "applied");
    equal(editView.error, undefined);
    equal(fixture.fileEditHandler.appliedEdits.length, 1);
    const appliedEdit = fixture.fileEditHandler.appliedEdits[0];
    ok(appliedEdit);
    equal(appliedEdit.id, editView.id);
    equal(appliedEdit.proposedContent, "export const answer = 43;\n");
    const editStatuses = fixture.view
      .ofType("messageUpdated")
      .map((event) => event.message.proposedEdit?.status)
      .filter((status) => status !== undefined);
    deepEqual(editStatuses, ["pending", "applying", "applied"]);
  });
  it("reports automatic apply failures when autoApplyEdits is enabled", async () => {
    const fixture = createFixture(sampleFile, {
      ...defaultSettings,
      autoApplyEdits: true,
    });
    fixture.fileEditHandler.applyError = new Error("The file changed after this edit was proposed.");
    const proposedMessage = await completeEditRequest(
      fixture,
      "<updated_file>\nexport const answer = 43;\n</updated_file>",
    );
    const editView = proposedMessage.proposedEdit;
    ok(editView);
    equal(editView.status, "error");
    equal(
      editView.error,
      "The file changed after this edit was proposed.",
    );
    equal(fixture.fileEditHandler.appliedEdits.length, 0);
  });
  it("supports a fenced code block fallback when proposing an edit", async () => {
    const fixture = createFixture();
    const proposedMessage = await completeEditRequest(
      fixture,
      "Here is the updated file:\n```typescript\nexport const answer = 43;\n```",
    );
    const editView = proposedMessage.proposedEdit;
    ok(editView);
    fixture.controller.processMessage({ type: "applyFileEdit", editId: editView.id });
    await flushAsyncWork();
    const appliedEdit = fixture.fileEditHandler.appliedEdits[0];
    ok(appliedEdit);
    equal(appliedEdit.proposedContent, "export const answer = 43;\n");
  });
  it("discards a proposed edit without changing the file", async () => {
    const fixture = createFixture();
    const proposedMessage = await completeEditRequest(
      fixture,
      "<updated_file>\nexport const answer = 43;\n</updated_file>",
    );
    const editView = proposedMessage.proposedEdit;
    ok(editView);
    fixture.controller.processMessage({ type: "discardFileEdit", editId: editView.id });
    const discardedMessage = findLatestEditMessage(fixture);
    ok(discardedMessage?.proposedEdit);
    equal(discardedMessage.proposedEdit.status, "discarded");
    equal(fixture.fileEditHandler.appliedEdits.length, 0);
    fixture.controller.processMessage({ type: "applyFileEdit", editId: editView.id });
    await flushAsyncWork();
    equal(fixture.fileEditHandler.appliedEdits.length, 0);
  });
  it("opens a diff for a proposed edit and reports diff failures", async () => {
    const fixture = createFixture();
    const proposedMessage = await completeEditRequest(
      fixture,
      "<updated_file>\nexport const answer = 43;\n</updated_file>",
    );
    const editView = proposedMessage.proposedEdit;
    ok(editView);
    fixture.controller.processMessage({ type: "openFileEditDiff", editId: editView.id });
    await flushAsyncWork();
    equal(fixture.fileEditHandler.diffRequests.length, 1);
    equal(fixture.fileEditHandler.diffRequests[0]?.id, editView.id);
    fixture.fileEditHandler.diffError = new Error("Could not open the preview.");
    fixture.controller.processMessage({ type: "openFileEditDiff", editId: editView.id });
    await flushAsyncWork();
    const notice = fixture.view.ofType("notice")[0];
    ok(notice);
    equal(notice.severity, "error");
    equal(notice.message, "Could not open the preview.");
  });
  it("reports apply failures as edit errors and allows dismissing them", async () => {
    const fixture = createFixture();
    const proposedMessage = await completeEditRequest(
      fixture,
      "<updated_file>\nexport const answer = 43;\n</updated_file>",
    );
    const editView = proposedMessage.proposedEdit;
    ok(editView);
    fixture.fileEditHandler.applyError = new Error(
      "The file changed after this edit was proposed.",
    );
    fixture.controller.processMessage({ type: "applyFileEdit", editId: editView.id });
    await flushAsyncWork();
    const failedMessage = findLatestEditMessage(fixture);
    ok(failedMessage?.proposedEdit);
    equal(failedMessage.proposedEdit.status, "error");
    equal(
      failedMessage.proposedEdit.error,
      "The file changed after this edit was proposed.",
    );
    equal(fixture.fileEditHandler.appliedEdits.length, 0);
    fixture.controller.processMessage({ type: "discardFileEdit", editId: editView.id });
    const dismissedMessage = findLatestEditMessage(fixture);
    ok(dismissedMessage?.proposedEdit);
    equal(dismissedMessage.proposedEdit.status, "discarded");
    equal(dismissedMessage.proposedEdit.error, undefined);
  });
  it("reports incomplete edit responses as errors without proposing an edit", async () => {
    const fixture = createFixture();
    fixture.controller.processMessage({
      type: "sendPrompt",
      prompt: "Change 42 to 43.",
      mode: "edit",
    });
    fixture.answerService.emitDelta("<updated_file>\nexport const answer = 43;\n");
    fixture.answerService.complete();
    await flushAsyncWork();
    const updatedMessages = fixture.view.ofType("messageUpdated");
    const updatedMessage = updatedMessages[updatedMessages.length - 1]?.message;
    ok(updatedMessage);
    equal(updatedMessage.status, "error");
    equal(updatedMessage.error, "Ollama returned an incomplete updated file.");
    equal(updatedMessage.proposedEdit, undefined);
    equal(updatedMessage.content, "");
    equal(fixture.view.ofType("messageDelta").length, 0);
  });
  it("does not keep raw edit output when an edit generation is stopped", async () => {
    const fixture = createFixture();
    fixture.controller.processMessage({
      type: "sendPrompt",
      prompt: "Change 42 to 43.",
      mode: "edit",
    });
    fixture.answerService.emitDelta("<updated_file>\nexport const answer = 43;\n");
    fixture.controller.processMessage({ type: "stopGeneration" });
    await flushAsyncWork();
    const updatedMessages = fixture.view.ofType("messageUpdated");
    const updatedMessage = updatedMessages[updatedMessages.length - 1]?.message;
    ok(updatedMessage);
    equal(updatedMessage.status, "stopped");
    equal(updatedMessage.content, "");
    equal(updatedMessage.proposedEdit, undefined);
  });
  it("ignores pending edits after the conversation is cleared", async () => {
    const fixture = createFixture();
    const proposedMessage = await completeEditRequest(
      fixture,
      "<updated_file>\nexport const answer = 43;\n</updated_file>",
    );
    const editView = proposedMessage.proposedEdit;
    ok(editView);
    fixture.controller.processMessage({ type: "clearConversation" });
    fixture.controller.processMessage({ type: "applyFileEdit", editId: editView.id });
    await flushAsyncWork();
    equal(fixture.fileEditHandler.appliedEdits.length, 0);
    fixture.controller.processMessage({ type: "ready" });
    const hydrateMessages = fixture.view.ofType("hydrate");
    const lastHydrate = hydrateMessages[hydrateMessages.length - 1];
    ok(lastHydrate);
    deepEqual(lastHydrate.messages, []);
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
