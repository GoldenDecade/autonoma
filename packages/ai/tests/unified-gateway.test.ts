import http from "node:http";
import type { LanguageModelV4CallOptions } from "@ai-sdk/provider";
import { describe, expect, it, vi } from "vitest";
import { validateAiProviderEnv } from "../src/env";
import {
    ModelRegistry,
    NotAVideoModelError,
    UNIFIED_SLOT_DEFAULTS,
    createProxyFetch,
    createUnifiedSlotEntries,
    isUnifiedGatewayConfigured,
    parseThinkingDepth,
    resolveOpenAIReasoningEffort,
    resolveUnifiedGatewayConfig,
    resolveUnifiedSlotConfigs,
    shouldUseProxyForTarget,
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

    it("maps reasoning_effort for Gemini models and omits it for unsupported gateway aliases", () => {
        expect(resolveOpenAIReasoningEffort("gemini-3.8-flash", "none")).toBe("none");
        expect(resolveOpenAIReasoningEffort("gemini-3.8-flash", "low")).toBe("low");
        expect(resolveOpenAIReasoningEffort("gemini-4-neon", "medium")).toBe("medium");
        expect(resolveOpenAIReasoningEffort("gemini-4-hydrogen", "high")).toBe("high");
        expect(resolveOpenAIReasoningEffort("deepseek", "low")).toBeUndefined();
        expect(resolveOpenAIReasoningEffort("deepseek", "none")).toBeUndefined();
        expect(resolveOpenAIReasoningEffort("deepseek-v4.1-flash-1214", "medium")).toBeUndefined();
        expect(resolveOpenAIReasoningEffort("gpt-sol", "high")).toBeUndefined();
        expect(resolveOpenAIReasoningEffort("openai/gpt-sol", "low")).toBeUndefined();
        expect(resolveOpenAIReasoningEffort("qwen", "low")).toBeUndefined();
        expect(resolveOpenAIReasoningEffort("qwen4-max", "medium")).toBeUndefined();
        expect(resolveOpenAIReasoningEffort("v0-pro", "high")).toBeUndefined();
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

    it("resolves proxyUrl with LLM_PROXY_URL taking precedence over HOME_EGRESS_HTTP_PROXY", () => {
        const fromPrimary = resolveUnifiedGatewayConfig({
            LLM_BASE_URL: "https://cli.85718571.xyz/v1",
            LLM_API_KEY: "k",
            LLM_PROXY_URL: "http://127.0.0.1:7890",
            HOME_EGRESS_HTTP_PROXY: "http://127.0.0.1:9999",
        });
        expect(fromPrimary.proxyUrl).toBe("http://127.0.0.1:7890");

        const fromFallback = resolveUnifiedGatewayConfig({
            LLM_BASE_URL: "https://cli.85718571.xyz/v1",
            LLM_API_KEY: "k",
            LLM_PROXY_URL: "   ",
            HOME_EGRESS_HTTP_PROXY: "http://127.0.0.1:9999",
        });
        expect(fromFallback.proxyUrl).toBe("http://127.0.0.1:9999");
    });

    it("creates 4 slot entries without InlineMp4VideoUploader, sets strictJsonSchema false, and merges provider options", async () => {
        const entries = createUnifiedSlotEntries({
            baseURL: "https://cli.85718571.xyz/v1",
            apiKey: "test-key",
            slots: UNIFIED_SLOT_DEFAULTS,
        });

        for (const entry of Object.values(entries)) {
            expect(entry.createUploader).toBeUndefined();
            expect(entry.defaultProviderOptions?.openai).toEqual({ strictJsonSchema: false });
        }

        const registry = new ModelRegistry({ models: entries });
        expect(registry.getModel({ model: "smart-visual", tag: "plan" }).modelId).toBe("gemini-4-neon");
        expect(registry.getModel({ model: "fast-visual", tag: "check" }).modelId).toBe("gemini-3.8-flash");
        expect(registry.getModel({ model: "pointer", tag: "ground" }).modelId).toBe("gemini-3.8-flash");
        expect(registry.getModel({ model: "fast-text", tag: "split" }).modelId).toBe("deepseek");
        expect(() => registry.getVideoModel({ model: "smart-visual", tag: "video" })).toThrow(NotAVideoModelError);

        // Verify slot defaultReasoning and defaultProviderOptions flow through middleware into doGenerate options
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
                    defaultProviderOptions: { openai: { strictJsonSchema: false } },
                },
                "fast-visual": {
                    createModel: () => fakeModel("gemini-3.8-flash") as never,
                    pricing: () => 0,
                    defaultReasoning: "none",
                    defaultProviderOptions: { openai: { strictJsonSchema: false } },
                },
                "fast-text": {
                    createModel: () => fakeModel("deepseek") as never,
                    pricing: () => 0,
                    defaultReasoning: "low",
                    defaultProviderOptions: { openai: { strictJsonSchema: false } },
                },
            },
        });

        const smart = mockRegistry.getModel({ model: "smart-visual", tag: "plan" });
        await smart.doGenerate({ prompt: [] } as never);
        expect(captured[0]?.providerOptions?.openai).toEqual({
            strictJsonSchema: false,
            reasoningEffort: "medium",
        });

        const fast = mockRegistry.getModel({ model: "fast-visual", tag: "check" });
        await fast.doGenerate({ prompt: [] } as never);
        expect(captured[1]?.providerOptions?.openai).toEqual({
            strictJsonSchema: false,
            reasoningEffort: "none",
        });

        const text = mockRegistry.getModel({ model: "fast-text", tag: "split" });
        await text.doGenerate({ prompt: [] } as never);
        expect(captured[2]?.providerOptions?.openai).toEqual({
            strictJsonSchema: false,
        });

        const overridden = mockRegistry.getModel({
            model: "fast-text",
            tag: "split",
            providerOptions: { openai: { strictJsonSchema: true } },
        });
        await overridden.doGenerate({ prompt: [] } as never);
        expect(captured[3]?.providerOptions?.openai).toEqual({
            strictJsonSchema: true,
        });
    });
});

describe("scoped proxy fetch", () => {
    it("bypasses loopback, private, and non-HTTP targets while enabling proxy for public HTTP(S) hosts", () => {
        const proxyUrl = "http://127.0.0.1:7890";

        expect(shouldUseProxyForTarget("http://localhost:4000/v1/chat/completions", proxyUrl)).toBe(false);
        expect(shouldUseProxyForTarget("http://127.0.0.1:9000/bucket", proxyUrl)).toBe(false);
        expect(shouldUseProxyForTarget("http://[::1]:8080/health", proxyUrl)).toBe(false);
        expect(shouldUseProxyForTarget("http://10.0.0.12:3000/api", proxyUrl)).toBe(false);
        expect(shouldUseProxyForTarget("http://192.168.1.5:3000/api", proxyUrl)).toBe(false);
        expect(shouldUseProxyForTarget("http://service.local/api", proxyUrl)).toBe(false);
        expect(shouldUseProxyForTarget("ws://cli.85718571.xyz/ws", proxyUrl)).toBe(false);

        expect(shouldUseProxyForTarget("https://cli.85718571.xyz/v1/chat/completions", proxyUrl)).toBe(true);
        expect(shouldUseProxyForTarget("http://example.com/api", proxyUrl)).toBe(true);
        expect(shouldUseProxyForTarget("https://cli.85718571.xyz/v1/chat/completions", "   ")).toBe(false);
    });

    it("sends loopback requests directly without touching the configured proxy", async () => {
        const server = http.createServer((_req, res) => {
            res.writeHead(200, { "content-type": "text/plain" });
            res.end("direct-ok");
        });

        await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
        const address = server.address();
        if (address == null || typeof address === "string") {
            throw new Error("Expected TCP server address");
        }
        try {
            const proxiedFetch = createProxyFetch("http://127.0.0.1:1");
            const response = await proxiedFetch(`http://127.0.0.1:${address.port}/ping`);
            expect(response.status).toBe(200);
            expect(await response.text()).toBe("direct-ok");
        } finally {
            await new Promise<void>((resolve, reject) => server.close((err) => (err != null ? reject(err) : resolve())));
        }
    });

    it("rejects invalid proxy protocols", () => {
        expect(() => createProxyFetch("socks5://127.0.0.1:1080")).toThrow(/Unsupported proxy protocol/);
    });
});
