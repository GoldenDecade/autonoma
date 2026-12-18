import type { LanguageModelV4CallOptions } from "@ai-sdk/provider";
import { describe, expect, it, vi } from "vitest";
import { validateAiProviderEnv } from "../src/env";
import {
    ModelRegistry,
    UNIFIED_SLOT_DEFAULTS,
    createUnifiedSlotEntries,
    isUnifiedGatewayConfigured,
    parseThinkingDepth,
    resolveOpenAIReasoningEffort,
    resolveUnifiedGatewayConfig,
    resolveUnifiedSlotConfigs,
} from "../src/index";
import { buildSettings } from "../src/registry/options";

describe("validateAiProviderEnv", () => {
    it("accepts unified gateway without legacy 3-provider keys", () => {
        expect(() =>
            validateAiProviderEnv({
                LLM_BASE_URL: "https://cli.85718571.xyz/v1",
                LLM_API_KEY: "test-key",
            }),
        ).not.toThrow();
    });

    it("accepts legacy 3-provider keys without unified gateway", () => {
        expect(() =>
            validateAiProviderEnv({
                GEMINI_API_KEY: "g",
                GROQ_KEY: "q",
                OPENROUTER_API_KEY: "o",
            }),
        ).not.toThrow();
    });

    it("rejects partial unified gateway configuration", () => {
        expect(() =>
            validateAiProviderEnv({
                LLM_BASE_URL: "https://cli.85718571.xyz/v1",
            }),
        ).toThrow(/LLM_BASE_URL and LLM_API_KEY/);

        expect(() =>
            validateAiProviderEnv({
                LLM_API_KEY: "test-key",
            }),
        ).toThrow(/LLM_BASE_URL and LLM_API_KEY/);
    });

    it("rejects whitespace-only unified gateway or legacy credentials consistently", () => {
        expect(() =>
            validateAiProviderEnv({
                LLM_BASE_URL: "https://cli.85718571.xyz/v1",
                LLM_API_KEY: "   ",
            }),
        ).toThrow(/LLM_BASE_URL and LLM_API_KEY/);

        expect(() =>
            validateAiProviderEnv({
                LLM_BASE_URL: "   ",
                LLM_API_KEY: "test-key",
            }),
        ).toThrow(/LLM_BASE_URL and LLM_API_KEY/);

        expect(() =>
            validateAiProviderEnv({
                LLM_BASE_URL: "   ",
                LLM_API_KEY: "   ",
            }),
        ).toThrow(/GEMINI_API_KEY, GROQ_KEY, OPENROUTER_API_KEY/);

        expect(() =>
            validateAiProviderEnv({
                GEMINI_API_KEY: "   ",
                GROQ_KEY: "q",
                OPENROUTER_API_KEY: "o",
            }),
        ).toThrow(/GEMINI_API_KEY/);

        expect(
            isUnifiedGatewayConfigured({
                LLM_BASE_URL: "https://cli.85718571.xyz/v1",
                LLM_API_KEY: "   ",
            }),
        ).toBe(false);
    });

    it("rejects when neither unified gateway nor all legacy keys are set", () => {
        expect(() => validateAiProviderEnv({ GEMINI_API_KEY: "g" })).toThrow(/GROQ_KEY, OPENROUTER_API_KEY/);
    });
});

describe("thinking depth & adaptive OpenAI reasoning_effort resolution", () => {
    it("normalizes off/none/low/medium/high and rejects invalid values", () => {
        expect(parseThinkingDepth(undefined, "medium")).toBe("medium");
        expect(parseThinkingDepth("none", "medium")).toBe("off");
        expect(parseThinkingDepth("OFF", "medium")).toBe("off");
        expect(parseThinkingDepth("High", "low")).toBe("high");
        expect(() => parseThinkingDepth("ultra", "low")).toThrow(/Invalid thinking depth/);
    });

    it("maps reasoning_effort for Gemini and DeepSeek models", () => {
        expect(resolveOpenAIReasoningEffort("gemini-3.8-flash", "none")).toBe("none");
        expect(resolveOpenAIReasoningEffort("gemini-3.8-flash", "low")).toBe("low");
        expect(resolveOpenAIReasoningEffort("gemini-4-neon", "medium")).toBe("medium");
        expect(resolveOpenAIReasoningEffort("gemini-4-hydrogen", "high")).toBe("high");
        expect(resolveOpenAIReasoningEffort("deepseek", "low")).toBe("low");
        expect(resolveOpenAIReasoningEffort("deepseek", "none")).toBeUndefined();
    });

    it("omits reasoning_effort for variant-suffixed aliases and non-reasoning models", () => {
        expect(resolveOpenAIReasoningEffort("gemini-4-neon-high", "medium")).toBeUndefined();
        expect(resolveOpenAIReasoningEffort("gemini-4-hydrogen-low", "high")).toBeUndefined();
        expect(resolveOpenAIReasoningEffort("gemini-4-neon(low)", "high")).toBeUndefined();
        expect(resolveOpenAIReasoningEffort("v0-mini", "low")).toBeUndefined();
        expect(resolveOpenAIReasoningEffort("medgemma-2", "medium")).toBeUndefined();
        expect(resolveOpenAIReasoningEffort("gemini-3.8-flash-tts", "low")).toBeUndefined();
        expect(resolveOpenAIReasoningEffort("lyria-3.5", "low")).toBeUndefined();
    });

    it("wires resolved OpenAI reasoningEffort into buildSettings", () => {
        const geminiOff = buildSettings({ model: "fast-visual", tag: "check", reasoning: "none" }, "gemini-3.8-flash");
        expect(geminiOff.providerOptions?.openai).toEqual({ reasoningEffort: "none" });

        const deepseekOff = buildSettings({ model: "fast-text", tag: "split", reasoning: "none" }, "deepseek");
        expect(deepseekOff.providerOptions?.openai).toBeUndefined();

        const fixedAlias = buildSettings(
            { model: "smart-visual", tag: "plan", reasoning: "high" },
            "gemini-4-neon-high",
        );
        expect(fixedAlias.providerOptions?.openai).toBeUndefined();
    });
});

describe("unified gateway slot config & ModelRegistry integration", () => {
    it("resolves default 4-slot models and thinking depths", () => {
        expect(isUnifiedGatewayConfigured({})).toBe(false);
        expect(
            isUnifiedGatewayConfigured({
                LLM_BASE_URL: "https://cli.85718571.xyz/v1",
                LLM_API_KEY: "k",
            }),
        ).toBe(true);

        const slots = resolveUnifiedSlotConfigs({});
        expect(slots).toEqual(UNIFIED_SLOT_DEFAULTS);
    });

    it("supports independent per-slot overrides", () => {
        const cfg = resolveUnifiedGatewayConfig({
            LLM_BASE_URL: "https://cli.85718571.xyz/v1",
            LLM_API_KEY: "k",
            LLM_SMART_VISUAL_MODEL: "gemini-4-hydrogen",
            LLM_SMART_VISUAL_THINKING: "high",
            LLM_POINTER_MODEL: "gemini-4-hydrogen-low",
            LLM_POINTER_THINKING: "low",
            LLM_FAST_TEXT_MODEL: "subq-savant-1.4",
            LLM_FAST_TEXT_THINKING: "off",
        });

        expect(cfg.slots["smart-visual"]).toEqual({ model: "gemini-4-hydrogen", thinking: "high" });
        expect(cfg.slots["fast-visual"]).toEqual(UNIFIED_SLOT_DEFAULTS["fast-visual"]);
        expect(cfg.slots.pointer).toEqual({ model: "gemini-4-hydrogen-low", thinking: "low" });
        expect(cfg.slots["fast-text"]).toEqual({ model: "subq-savant-1.4", thinking: "off" });
    });

    it("creates 4 slot entries with video uploader on smart-visual and applies slot defaultReasoning", async () => {
        const entries = createUnifiedSlotEntries({
            baseURL: "https://cli.85718571.xyz/v1",
            apiKey: "test-key",
            slots: UNIFIED_SLOT_DEFAULTS,
        });

        const registry = new ModelRegistry({ models: entries });
        expect(registry.getModel({ model: "smart-visual", tag: "plan" }).modelId).toBe("gemini-4-neon");
        expect(registry.getModel({ model: "fast-visual", tag: "check" }).modelId).toBe("gemini-3.8-flash");
        expect(registry.getModel({ model: "pointer", tag: "ground" }).modelId).toBe("gemini-3.8-flash");
        expect(registry.getModel({ model: "fast-text", tag: "split" }).modelId).toBe("deepseek");
        expect(registry.getVideoModel({ model: "smart-visual", tag: "video" }).uploader).toBeDefined();

        // Verify slot defaultReasoning flows through middleware into doGenerate options
        const captured: LanguageModelV4CallOptions[] = [];
        const fakeModel = (modelId: string) => ({
            specificationVersion: "v3" as const,
            provider: "openai.chat",
            modelId,
            supportedUrls: {},
            doGenerate: vi.fn(async (opts: LanguageModelV4CallOptions) => {
                captured.push(opts);
                return {
                    content: [{ type: "text" as const, text: "ok" }],
                    finishReason: { unified: "stop" as const, raw: "stop" },
                    usage: {
                        inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
                        outputTokens: { total: 1, text: 1, reasoning: 0 },
                    },
                    warnings: [],
                };
            }),
            doStream: vi.fn(),
        });

        const mockRegistry = new ModelRegistry({
            models: {
                "smart-visual": {
                    createModel: () => fakeModel("gemini-4-neon") as never,
                    pricing: () => 0,
                    defaultReasoning: "medium",
                },
                "fast-visual": {
                    createModel: () => fakeModel("gemini-3.8-flash") as never,
                    pricing: () => 0,
                    defaultReasoning: "none",
                },
            },
        });

        const smart = mockRegistry.getModel({ model: "smart-visual", tag: "plan" });
        await smart.doGenerate({ prompt: [] } as never);
        expect(captured[0]?.providerOptions?.openai).toEqual({ reasoningEffort: "medium" });

        const fast = mockRegistry.getModel({ model: "fast-visual", tag: "check" });
        await fast.doGenerate({ prompt: [] } as never);
        expect(captured[1]?.providerOptions?.openai).toEqual({ reasoningEffort: "none" });
    });
});
