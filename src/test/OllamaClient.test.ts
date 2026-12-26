import {
  deepEqual,
  equal,
  ok,
  rejects,
  throws,
} from "node:assert/strict";
import { describe, it } from "node:test";
import {
  normalizeOllamaBaseUrl,
  OllamaClientError,
  OllamaHttpClient,
  type FetchFunction,
  type OllamaChatRequest,
} from "../ollama/OllamaClient";
import { isAbortError } from "../shared/AbortError";
const sampleRequest: OllamaChatRequest = {
  model: "qwen3.5:2b",
  messages: [
    { role: "system", content: "You are helpful." },
    { role: "user", content: "Hello" },
  ],
};
interface RecordedFetchCall {
  readonly url: string;
  readonly init: RequestInit | undefined;
}
function createFakeFetch(
  handler: (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
): { readonly fetchFunction: FetchFunction; readonly calls: RecordedFetchCall[] } {
  const calls: RecordedFetchCall[] = [];
  const fetchFunction: FetchFunction = async (input, init) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, init });
    return handler(input, init);
  };
  return { fetchFunction, calls };
}
function createStreamResponse(byteChunks: readonly Uint8Array[], status = 200): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of byteChunks) {
        controller.enqueue(chunk);
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status,
    headers: { "Content-Type": "application/x-ndjson" },
  });
}
describe("normalizeOllamaBaseUrl", () => {
  it("adds a protocol and trims trailing slashes", () => {
    equal(normalizeOllamaBaseUrl("localhost:11434"), "http://localhost:11434");
    equal(normalizeOllamaBaseUrl("  localhost:11434/  "), "http://localhost:11434");
    equal(
      normalizeOllamaBaseUrl("https://ollama.example.com/proxy///"),
      "https://ollama.example.com/proxy",
    );
  });
  it("rejects empty, non-http, malformed, and query-bearing URLs", () => {
    throws(() => normalizeOllamaBaseUrl("   "), /base URL is empty/);
    throws(() => normalizeOllamaBaseUrl("ftp://localhost:11434"), /http:\/\/ or https:\/\//);
    throws(() => normalizeOllamaBaseUrl("http://bad host:11434"), /not a valid URL/);
    throws(() => normalizeOllamaBaseUrl("http://localhost:11434?token=abc"), /query string/);
    throws(() => normalizeOllamaBaseUrl("http://localhost:11434/#fragment"), /fragment/);
  });
});
describe("OllamaHttpClient.listModels", () => {
  it("requests /api/tags and returns sorted, unique model names", async () => {
    const { fetchFunction, calls } = createFakeFetch(async () =>
      new Response(
        JSON.stringify({
          models: [
            { name: "qwen3.5:2b" },
            { name: "llama3:8b" },
            { model: "qwen3.5:2b" },
            { name: "  " },
            null,
            { name: "llama3:8b" },
            { model: "mimo-v2.6:9b" },
          ],
        }),
        { status: 200 },
      ),
    );
    const client = new OllamaHttpClient("http://localhost:11434/", fetchFunction);
    const models = await client.listModels();
    deepEqual(models, [
      { name: "llama3:8b" },
      { name: "mimo-v2.6:9b" },
      { name: "qwen3.5:2b" },
    ]);
    equal(calls.length, 1);
    equal(calls[0]?.url, "http://localhost:11434/api/tags");
    equal(calls[0]?.init?.method, "GET");
  });
  it("returns an empty list when the response has no models array", async () => {
    const { fetchFunction } = createFakeFetch(async () =>
      new Response(JSON.stringify({}), { status: 200 }),
    );
    const client = new OllamaHttpClient("http://localhost:11434", fetchFunction);
    deepEqual(await client.listModels(), []);
  });
  it("surfaces the Ollama API error message", async () => {
    const { fetchFunction } = createFakeFetch(async () =>
      new Response(JSON.stringify({ error: "something went wrong" }), { status: 500 }),
    );
    const client = new OllamaHttpClient("http://localhost:11434", fetchFunction);
    await rejects(
      client.listModels(),
      (error: unknown) =>
        error instanceof OllamaClientError &&
        error.message === "Ollama error: something went wrong",
    );
  });
  it("reports malformed JSON responses", async () => {
    const { fetchFunction } = createFakeFetch(async () =>
      new Response("not json", { status: 200 }),
    );
    const client = new OllamaHttpClient("http://localhost:11434", fetchFunction);
    await rejects(
      client.listModels(),
      (error: unknown) =>
        error instanceof OllamaClientError &&
        error.message === "Ollama returned an invalid response while listing models.",
    );
  });
});
describe("OllamaHttpClient.streamChat", () => {
  it("streams NDJSON chunks split across network and UTF-8 boundaries", async () => {
    const firstChunk = JSON.stringify({
      message: { role: "assistant", content: "Привет, " },
      done: false,
    });
    const secondChunk = JSON.stringify({
      message: { role: "assistant", content: "world" },
      done: true,
    });
    const responseBytes = new TextEncoder().encode(`${firstChunk}\n${secondChunk}\n`);
    const multiByteStart = responseBytes.indexOf(0xd0);
    ok(multiByteStart > 0);
    const finalByteIndex = responseBytes.length - 1;
    const { fetchFunction, calls } = createFakeFetch(async () =>
      createStreamResponse([
        responseBytes.slice(0, multiByteStart + 1),
        responseBytes.slice(multiByteStart + 1, finalByteIndex),
        responseBytes.slice(finalByteIndex),
      ]),
    );
    const client = new OllamaHttpClient("http://localhost:11434", fetchFunction);
    const receivedContent: string[] = [];
    const abortController = new AbortController();
    await client.streamChat(
      sampleRequest,
      (content) => receivedContent.push(content),
      abortController.signal,
    );
    deepEqual(receivedContent, ["Привет, ", "world"]);
    equal(calls.length, 1);
    equal(calls[0]?.url, "http://localhost:11434/api/chat");
    equal(calls[0]?.init?.method, "POST");
    deepEqual(calls[0]?.init?.headers, { "Content-Type": "application/json" });
    equal(calls[0]?.init?.signal, abortController.signal);
    const requestBody = JSON.parse(String(calls[0]?.init?.body)) as {
      readonly model: string;
      readonly stream: boolean;
      readonly messages: readonly { readonly role: string; readonly content: string }[];
    };
    equal(requestBody.model, "qwen3.5:2b");
    equal(requestBody.stream, true);
    equal("options" in requestBody, false);
    deepEqual(requestBody.messages, sampleRequest.messages);
  });
  it("forwards Ollama options such as num_ctx in the request body", async () => {
    const responseLine = JSON.stringify({
      message: { role: "assistant", content: "ok" },
      done: true,
    });
    const { fetchFunction, calls } = createFakeFetch(async () =>
      createStreamResponse([new TextEncoder().encode(`${responseLine}\n`)]),
    );
    const client = new OllamaHttpClient("http://localhost:11434", fetchFunction);
    await client.streamChat(
      { ...sampleRequest, options: { num_ctx: 16384 } },
      () => undefined,
    );
    const requestBody = JSON.parse(String(calls[0]?.init?.body)) as {
      readonly options?: { readonly num_ctx?: number };
    };
    deepEqual(requestBody.options, { num_ctx: 16384 });
  });
  it("processes a final JSON line that has no trailing newline", async () => {
    const singleLine = JSON.stringify({
      message: { role: "assistant", content: "No trailing newline" },
      done: true,
    });
    const { fetchFunction } = createFakeFetch(async () =>
      createStreamResponse([new TextEncoder().encode(singleLine)]),
    );
    const client = new OllamaHttpClient("http://localhost:11434", fetchFunction);
    const receivedContent: string[] = [];
    await client.streamChat(sampleRequest, (content) => receivedContent.push(content));
    deepEqual(receivedContent, ["No trailing newline"]);
  });
  it("reports API errors from a non-success response", async () => {
    const { fetchFunction } = createFakeFetch(async () =>
      new Response(
        JSON.stringify({ error: "model 'missing:latest' not found, try pulling it first" }),
        { status: 404 },
      ),
    );
    const client = new OllamaHttpClient("http://localhost:11434", fetchFunction);
    await rejects(
      client.streamChat(sampleRequest, () => undefined),
      (error: unknown) =>
        error instanceof OllamaClientError &&
        error.message ===
          "Ollama error: model 'missing:latest' not found, try pulling it first",
    );
  });
  it("reports plain HTTP failures when the error body is not JSON", async () => {
    const { fetchFunction } = createFakeFetch(async () =>
      new Response("upstream failure", { status: 503, statusText: "Service Unavailable" }),
    );
    const client = new OllamaHttpClient("http://localhost:11434", fetchFunction);
    await rejects(
      client.streamChat(sampleRequest, () => undefined),
      (error: unknown) =>
        error instanceof OllamaClientError &&
        error.message === "Ollama returned HTTP 503 Service Unavailable.",
    );
  });
  it("reports error chunks sent inside the stream", async () => {
    const { fetchFunction } = createFakeFetch(async () =>
      createStreamResponse([
        new TextEncoder().encode(
          `${JSON.stringify({ error: "model runner crashed" })}\n`,
        ),
      ]),
    );
    const client = new OllamaHttpClient("http://localhost:11434", fetchFunction);
    await rejects(
      client.streamChat(sampleRequest, () => undefined),
      (error: unknown) =>
        error instanceof OllamaClientError &&
        error.message === "Ollama error: model runner crashed",
    );
  });
  it("reports malformed streaming lines", async () => {
    const { fetchFunction } = createFakeFetch(async () =>
      createStreamResponse([new TextEncoder().encode("{broken json}\n")]),
    );
    const client = new OllamaHttpClient("http://localhost:11434", fetchFunction);
    await rejects(
      client.streamChat(sampleRequest, () => undefined),
      (error: unknown) =>
        error instanceof OllamaClientError &&
        error.message === "Ollama returned an invalid streaming response.",
    );
  });
  it("explains how to fix connection failures", async () => {
    const { fetchFunction } = createFakeFetch(async () => {
      throw new TypeError("fetch failed");
    });
    const client = new OllamaHttpClient("http://localhost:11434", fetchFunction);
    await rejects(
      client.streamChat(sampleRequest, () => undefined),
      (error: unknown) =>
        error instanceof OllamaClientError &&
        error.message.includes("Could not connect to Ollama at http://localhost:11434") &&
        error.message.includes("ollamaFileAgent.baseUrl"),
    );
  });
  it("preserves abort errors so callers can treat cancellation separately", async () => {
    const abortController = new AbortController();
    const { fetchFunction } = createFakeFetch(
      async (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => reject(new DOMException("The operation was aborted.", "AbortError")),
            { once: true },
          );
        }),
    );
    const client = new OllamaHttpClient("http://localhost:11434", fetchFunction);
    const streamPromise = client.streamChat(
      sampleRequest,
      () => undefined,
      abortController.signal,
    );
    abortController.abort();
    await rejects(streamPromise, (error: unknown) => isAbortError(error));
  });
  it("wraps stream read failures with a connection interruption message", async () => {
    const { fetchFunction } = createFakeFetch(async () => {
      const brokenStream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.error(new TypeError("terminated"));
        },
      });
      return new Response(brokenStream, { status: 200 });
    });
    const client = new OllamaHttpClient("http://localhost:11434", fetchFunction);
    await rejects(
      client.streamChat(sampleRequest, () => undefined),
      (error: unknown) =>
        error instanceof OllamaClientError &&
        error.message ===
          "The connection to Ollama at http://localhost:11434 was interrupted while generating the answer.",
    );
  });
  it("rejects responses without a body", async () => {
    const { fetchFunction } = createFakeFetch(
      async () => ({ ok: true, body: null }) as unknown as Response,
    );
    const client = new OllamaHttpClient("http://localhost:11434", fetchFunction);
    await rejects(
      client.streamChat(sampleRequest, () => undefined),
      (error: unknown) =>
        error instanceof OllamaClientError &&
        error.message === "Ollama returned an empty response stream.",
    );
  });
  it("rejects streams that finish without any answer content", async () => {
    const { fetchFunction } = createFakeFetch(async () =>
      createStreamResponse([
        new TextEncoder().encode(`${JSON.stringify({ done: true, message: { role: "assistant", content: "" } })}\n`),
      ]),
    );
    const client = new OllamaHttpClient("http://localhost:11434", fetchFunction);
    await rejects(
      client.streamChat(sampleRequest, () => undefined),
      (error: unknown) =>
        error instanceof OllamaClientError && error.message === "Ollama returned an empty answer.",
    );
  });
});
