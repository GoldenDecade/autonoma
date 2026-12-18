import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";

const thinkingDepthSchema = z
    .enum(["off", "none", "low", "medium", "high"])
    .optional();

export const env = createEnv({
    server: {
        // Unified OpenAI-compatible model gateway (e.g. CLIProxyAPI at https://cli.85718571.xyz/v1)
        LLM_BASE_URL: z.string().url().optional(),
        LLM_API_KEY: z.string().min(1).optional(),

        // Independent per-slot model and thinking depth configuration (used when unified gateway is enabled)
        LLM_SMART_VISUAL_MODEL: z.string().min(1).optional(),
        LLM_SMART_VISUAL_THINKING: thinkingDepthSchema,
        LLM_FAST_VISUAL_MODEL: z.string().min(1).optional(),
        LLM_FAST_VISUAL_THINKING: thinkingDepthSchema,
        LLM_POINTER_MODEL: z.string().min(1).optional(),
        LLM_POINTER_THINKING: thinkingDepthSchema,
        LLM_FAST_TEXT_MODEL: z.string().min(1).optional(),
        LLM_FAST_TEXT_THINKING: thinkingDepthSchema,

        // Legacy 3-provider keys (required only when LLM_BASE_URL + LLM_API_KEY are not configured)
        GROQ_KEY: z.string().min(1).optional(),
        GEMINI_API_KEY: z.string().min(1).optional(),
        OPENROUTER_API_KEY: z.string().min(1).optional(),
    },
    runtimeEnv: process.env,
    emptyStringAsUndefined: true,
    skipValidation: process.env["VITEST"] != null,
});

export function validateAiProviderEnv(source: {
    LLM_BASE_URL?: string;
    LLM_API_KEY?: string;
    GEMINI_API_KEY?: string;
    GROQ_KEY?: string;
    OPENROUTER_API_KEY?: string;
}): void {
    const hasBaseUrl = Boolean(source.LLM_BASE_URL);
    const hasApiKey = Boolean(source.LLM_API_KEY);

    if (hasBaseUrl !== hasApiKey) {
        throw new Error(
            "Unified LLM gateway requires both LLM_BASE_URL and LLM_API_KEY to be set together.",
        );
    }

    if (hasBaseUrl && hasApiKey) {
        return;
    }

    const missing: string[] = [];
    if (!source.GEMINI_API_KEY) missing.push("GEMINI_API_KEY");
    if (!source.GROQ_KEY) missing.push("GROQ_KEY");
    if (!source.OPENROUTER_API_KEY) missing.push("OPENROUTER_API_KEY");

    if (missing.length > 0) {
        throw new Error(
            `Missing AI credentials: configure either unified gateway (LLM_BASE_URL + LLM_API_KEY) or legacy provider keys (${missing.join(", ")}).`,
        );
    }
}

if (process.env["VITEST"] == null) {
    validateAiProviderEnv(env);
}
