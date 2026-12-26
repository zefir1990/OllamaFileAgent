import { isAbortError } from "../shared/AbortError";
export type OllamaChatRole = "system" | "user" | "assistant";
export interface OllamaChatMessage {
  readonly role: OllamaChatRole;
  readonly content: string;
}
export interface OllamaChatOptions {
  readonly num_ctx?: number;
}
export interface OllamaChatRequest {
  readonly model: string;
  readonly messages: readonly OllamaChatMessage[];
  readonly options?: OllamaChatOptions;
}
export interface OllamaModel {
  readonly name: string;
}
export interface OllamaChatClient {
  listModels(signal?: AbortSignal): Promise<readonly OllamaModel[]>;
  streamChat(
    request: OllamaChatRequest,
    onContent: (content: string) => void,
    signal?: AbortSignal,
  ): Promise<void>;
}
export type OllamaChatClientFactory = (baseUrl: string) => OllamaChatClient;
export type FetchFunction = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
export class OllamaClientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OllamaClientError";
  }
}
export function normalizeOllamaBaseUrl(rawBaseUrl: string): string {
  const trimmedBaseUrl = rawBaseUrl.trim();
  if (trimmedBaseUrl.length === 0) {
    throw new OllamaClientError(
      'The Ollama base URL is empty. Set "ollamaFileAgent.baseUrl" in Settings.',
    );
  }
  const hasProtocol = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmedBaseUrl);
  const candidateBaseUrl = hasProtocol ? trimmedBaseUrl : `http://${trimmedBaseUrl}`;
  let parsedBaseUrl: URL;
  try {
    parsedBaseUrl = new URL(candidateBaseUrl);
  } catch {
    throw new OllamaClientError(`The Ollama base URL "${rawBaseUrl}" is not a valid URL.`);
  }
  if (parsedBaseUrl.protocol !== "http:" && parsedBaseUrl.protocol !== "https:") {
    throw new OllamaClientError("The Ollama base URL must start with http:// or https://.");
  }
  if (parsedBaseUrl.search.length > 0 || parsedBaseUrl.hash.length > 0) {
    throw new OllamaClientError(
      "The Ollama base URL must not include a query string or fragment.",
    );
  }
  return candidateBaseUrl.replace(/\/+$/, "");
}
export class OllamaHttpClient implements OllamaChatClient {
  private readonly baseUrl: string;
  constructor(
    rawBaseUrl: string,
    private readonly fetchFunction: FetchFunction = globalThis.fetch,
  ) {
    this.baseUrl = normalizeOllamaBaseUrl(rawBaseUrl);
  }
  async listModels(signal?: AbortSignal): Promise<readonly OllamaModel[]> {
    const response = await this.sendRequest("/api/tags", {
      method: "GET",
      ...(signal ? { signal } : {}),
    });
    if (!response.ok) {
      throw new OllamaClientError(await this.readErrorMessage(response));
    }
    const payload = await this.readJsonPayload<{ readonly models?: unknown }>(
      response,
      "Ollama returned an invalid response while listing models.",
    );
    if (!Array.isArray(payload.models)) {
      return [];
    }
    const modelNames = new Set<string>();
    for (const candidateModel of payload.models) {
      const modelName = readModelName(candidateModel);
      if (modelName) {
        modelNames.add(modelName);
      }
    }
    return [...modelNames]
      .sort((leftName, rightName) => leftName.localeCompare(rightName))
      .map((name) => ({ name }));
  }
  async streamChat(
    request: OllamaChatRequest,
    onContent: (content: string) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const response = await this.sendRequest("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: request.model,
        messages: request.messages,
        stream: true,
        ...(request.options ? { options: request.options } : {}),
      }),
      ...(signal ? { signal } : {}),
    });
    if (!response.ok) {
      throw new OllamaClientError(await this.readErrorMessage(response));
    }
    if (!response.body) {
      throw new OllamaClientError("Ollama returned an empty response stream.");
    }
    let receivedContent = false;
    await this.consumeStream(response.body, (content) => {
      receivedContent = true;
      onContent(content);
    });
    if (!receivedContent) {
      throw new OllamaClientError("Ollama returned an empty answer.");
    }
  }
  private async sendRequest(path: string, init: RequestInit): Promise<Response> {
    try {
      return await this.fetchFunction(`${this.baseUrl}${path}`, init);
    } catch (error) {
      if (isAbortError(error)) {
        throw error;
      }
      throw new OllamaClientError(
        `Could not connect to Ollama at ${this.baseUrl}. Make sure Ollama is running and check the "ollamaFileAgent.baseUrl" setting.`,
      );
    }
  }
  private async consumeStream(
    body: ReadableStream<Uint8Array>,
    onContent: (content: string) => void,
  ): Promise<void> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let bufferedText = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        bufferedText += decoder.decode(value, { stream: true });
        bufferedText = this.consumeCompleteLines(bufferedText, onContent);
      }
      bufferedText += decoder.decode();
      this.consumeLine(bufferedText, onContent);
    } catch (error) {
      if (error instanceof OllamaClientError || isAbortError(error)) {
        throw error;
      }
      throw new OllamaClientError(
        `The connection to Ollama at ${this.baseUrl} was interrupted while generating the answer.`,
      );
    } finally {
      reader.releaseLock();
    }
  }
  private consumeCompleteLines(
    bufferedText: string,
    onContent: (content: string) => void,
  ): string {
    const lines = bufferedText.split("\n");
    const incompleteLine = lines.pop() ?? "";
    for (const line of lines) {
      this.consumeLine(line, onContent);
    }
    return incompleteLine;
  }
  private consumeLine(rawLine: string, onContent: (content: string) => void): void {
    const trimmedLine = rawLine.trim();
    if (trimmedLine.length === 0) {
      return;
    }
    let parsedLine: unknown;
    try {
      parsedLine = JSON.parse(trimmedLine);
    } catch {
      throw new OllamaClientError("Ollama returned an invalid streaming response.");
    }
    if (!isRecord(parsedLine)) {
      throw new OllamaClientError("Ollama returned an invalid streaming response.");
    }
    if (typeof parsedLine.error === "string" && parsedLine.error.trim().length > 0) {
      throw new OllamaClientError(`Ollama error: ${parsedLine.error.trim()}`);
    }
    const message = parsedLine.message;
    if (!isRecord(message)) {
      return;
    }
    const content = message.content;
    if (typeof content === "string" && content.length > 0) {
      onContent(content);
    }
  }
  private async readErrorMessage(response: Response): Promise<string> {
    let responseText = "";
    try {
      responseText = await response.text();
    } catch (error) {
      if (isAbortError(error)) {
        throw error;
      }
    }
    const trimmedResponseText = responseText.trim();
    if (trimmedResponseText.length > 0) {
      try {
        const payload: unknown = JSON.parse(trimmedResponseText);
        if (isRecord(payload) && typeof payload.error === "string" && payload.error.trim().length > 0) {
          return `Ollama error: ${payload.error.trim()}`;
        }
      } catch {
        return this.formatHttpError(response);
      }
    }
    return this.formatHttpError(response);
  }
  private formatHttpError(response: Response): string {
    const statusText = response.statusText ? ` ${response.statusText}` : "";
    return `Ollama returned HTTP ${response.status}${statusText}.`;
  }
  private async readJsonPayload<TPayload>(response: Response, errorMessage: string): Promise<TPayload> {
    let responseText: string;
    try {
      responseText = await response.text();
    } catch (error) {
      if (isAbortError(error)) {
        throw error;
      }
      throw new OllamaClientError(errorMessage);
    }
    try {
      return JSON.parse(responseText) as TPayload;
    } catch {
      throw new OllamaClientError(errorMessage);
    }
  }
}
function readModelName(candidateModel: unknown): string | undefined {
  if (!isRecord(candidateModel)) {
    return undefined;
  }
  const candidateName =
    typeof candidateModel.name === "string"
      ? candidateModel.name
      : typeof candidateModel.model === "string"
        ? candidateModel.model
        : undefined;
  const trimmedName = candidateName?.trim();
  return trimmedName && trimmedName.length > 0 ? trimmedName : undefined;
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
