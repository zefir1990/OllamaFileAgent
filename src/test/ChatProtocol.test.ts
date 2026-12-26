import { equal } from "node:assert/strict";
import { describe, it } from "node:test";
import { isWebviewToExtensionMessage } from "../webview/ChatProtocol";
import { createValidWebviewMessages } from "./Helpers";
describe("isWebviewToExtensionMessage", () => {
  it("accepts every supported webview message", () => {
    for (const message of createValidWebviewMessages()) {
      equal(isWebviewToExtensionMessage(message), true, JSON.stringify(message));
    }
    equal(isWebviewToExtensionMessage({ type: "ready", ignored: true }), true);
  });
  it("rejects malformed and unknown messages", () => {
    const invalidMessages: readonly unknown[] = [
      null,
      undefined,
      "ready",
      42,
      {},
      { type: "unknown" },
      { type: "sendPrompt" },
      { type: "sendPrompt", prompt: "Explain this file" },
      { type: "sendPrompt", prompt: "Explain this file", mode: "rewrite" },
      { type: "sendPrompt", prompt: 42, mode: "ask" },
      { type: "applyFileEdit" },
      { type: "applyFileEdit", editId: 42 },
      { type: "discardFileEdit" },
      { type: "openFileEditDiff" },
      { type: "openFileEditDiff", editId: 42 },
      { type: "openExternal" },
      { type: "openExternal", url: 42 },
    ];
    for (const invalidMessage of invalidMessages) {
      equal(
        isWebviewToExtensionMessage(invalidMessage),
        false,
        JSON.stringify(invalidMessage),
      );
    }
  });
});
