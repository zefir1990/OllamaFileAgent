import { equal } from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_CONTEXT_LENGTH,
  MINIMUM_CONTEXT_LENGTH,
  normalizeContextLength,
} from "../config/AgentSettings";
describe("normalizeContextLength", () => {
  it("keeps valid integer context lengths at or above the minimum", () => {
    equal(normalizeContextLength(MINIMUM_CONTEXT_LENGTH), 512);
    equal(normalizeContextLength(8192), 8192);
    equal(normalizeContextLength(32768), 32768);
  });
  it("falls back to the default for invalid context lengths", () => {
    equal(normalizeContextLength(0), DEFAULT_CONTEXT_LENGTH);
    equal(normalizeContextLength(511), DEFAULT_CONTEXT_LENGTH);
    equal(normalizeContextLength(-4096), DEFAULT_CONTEXT_LENGTH);
    equal(normalizeContextLength(8192.5), DEFAULT_CONTEXT_LENGTH);
    equal(normalizeContextLength(Number.NaN), DEFAULT_CONTEXT_LENGTH);
    equal(normalizeContextLength(Number.POSITIVE_INFINITY), DEFAULT_CONTEXT_LENGTH);
  });
});
