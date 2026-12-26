import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { env } from "../env";
import type { LanguageModel } from "./model-registry";

/**
 * The minimal provider surface {@link LLMProvider} relies on: a `languageModel` factory. We only
 * resolve language models, so we require just this rather than the full AI SDK `Provider` - which
 * lets partial providers (e.g. OpenRouter's, which omits `embeddingModel` / `specificationVersion`)
 * be wrapped. The `never` parameters keep the constraint contravariantly permissive across providers
 * whose `languageModel` accepts a narrower model-id union or its own settings shape.
 */
interface LanguageModelProvider {
    languageModel(modelId: never, settings?: never): LanguageModel;
}

/** Singleton class to create an LLM provider instance. */
export class LLMProvider<TProvider extends LanguageModelProvider> {
    private instance: TProvider | null = null;

    constructor(private readonly createProvider: () => TProvider) {}

    private getInstance(): TProvider {
        if (this.instance == null) this.instance = this.createProvider();

        // biome-ignore lint/style/noNonNullAssertion: This is never null
        return this.instance!;
    }

    /**
     * Resolve a model, optionally with the provider's own model settings (e.g. OpenRouter's `extraBody`, which
     * carries per-model routing preferences).
     */
    public getModel(
        modelId: Parameters<TProvider["languageModel"]>[0],
        settings?: Parameters<TProvider["languageModel"]>[1],
    ): LanguageModel {
        return this.getInstance().languageModel(modelId, settings);
    }
}

export const groqProvider = new LLMProvider(() => createGroq({ apiKey: env.GROQ_KEY ?? "" }));

export const googleProvider = new LLMProvider(() => createGoogleGenerativeAI({ apiKey: env.GEMINI_API_KEY ?? "" }));

export const openRouterProvider = new LLMProvider(() => createOpenRouter({ apiKey: env.OPENROUTER_API_KEY ?? "" }));

/**
 * Create a unified OpenAI-compatible Chat Completions provider (e.g. CLIProxyAPI).
 * Uses `.chat(modelId)` so requests always target `/chat/completions`, includes an
 * explicit User-Agent header to avoid WAF/Cloudflare 1010 rejections, and accepts
 * an optional scoped `fetch` implementation (e.g. for HTTP CONNECT egress proxying).
 */
export function createUnifiedOpenAIProvider(
    baseURL: string,
    apiKey: string,
    fetchFn?: typeof globalThis.fetch,
): LLMProvider<{
    languageModel(modelId: string): LanguageModel;
}> {
    return new LLMProvider(() => {
        const openai = createOpenAI({
            baseURL,
            apiKey,
            headers: {
                "User-Agent": "autonoma-ai/1.0",
            },
            fetch: fetchFn,
        });

        return {
            languageModel(modelId: string): LanguageModel {
                return openai.chat(modelId);
            },
        };
    });
}
