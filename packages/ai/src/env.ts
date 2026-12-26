import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";

const nonEmptyTrimmedString = z.string().trim().min(1).optional();

const thinkingDepthSchema = z.enum(["off", "none", "low", "medium", "high"]).optional();

export const env = createEnv({
    server: {
        // Unified OpenAI-compatible model gateway (e.g. CLIProxyAPI at https://cli.85718571.xyz/v1)
        LLM_BASE_URL: z.string().trim().url().optional(),
        LLM_API_KEY: nonEmptyTrimmedString,

        // Optional HTTP/HTTPS proxy URL scoped strictly to unified LLM gateway calls
        LLM_PROXY_URL: z.string().trim().url().optional(),
        HOME_EGRESS_HTTP_PROXY: z.string().trim().url().optional(),

        // Independent per-slot model and thinking depth configuration (used when unified gateway is enabled)
        LLM_SMART_VISUAL_MODEL: nonEmptyTrimmedString,
        LLM_SMART_VISUAL_THINKING: thinkingDepthSchema,
        LLM_FAST_VISUAL_MODEL: nonEmptyTrimmedString,
        LLM_FAST_VISUAL_THINKING: thinkingDepthSchema,
        LLM_POINTER_MODEL: nonEmptyTrimmedString,
        LLM_POINTER_THINKING: thinkingDepthSchema,
        LLM_FAST_TEXT_MODEL: nonEmptyTrimmedString,
        LLM_FAST_TEXT_THINKING: thinkingDepthSchema,

        // Legacy 3-provider keys (required only when LLM_BASE_URL + LLM_API_KEY are not configured)
        GROQ_KEY: nonEmptyTrimmedString,
        GEMINI_API_KEY: nonEmptyTrimmedString,
        OPENROUTER_API_KEY: nonEmptyTrimmedString,
    },
    runtimeEnv: process.env,
    emptyStringAsUndefined: true,
    skipValidation: process.env["VITEST"] != null,
});

const hasNonEmptyValue = (value: string | undefined): boolean => Boolean(value?.trim());

export function validateAiProviderEnv(source: {
    LLM_BASE_URL?: string;
    LLM_API_KEY?: string;
    GEMINI_API_KEY?: string;
    GROQ_KEY?: string;
    OPENROUTER_API_KEY?: string;
}): void {
    const hasBaseUrl = hasNonEmptyValue(source.LLM_BASE_URL);
    const hasApiKey = hasNonEmptyValue(source.LLM_API_KEY);

    if (hasBaseUrl !== hasApiKey) {
        throw new Error("Unified LLM gateway requires both LLM_BASE_URL and LLM_API_KEY to be set together.");
    }

    if (hasBaseUrl && hasApiKey) {
        return;
    }

    const missing: string[] = [];
    if (!hasNonEmptyValue(source.GEMINI_API_KEY)) missing.push("GEMINI_API_KEY");
    if (!hasNonEmptyValue(source.GROQ_KEY)) missing.push("GROQ_KEY");
    if (!hasNonEmptyValue(source.OPENROUTER_API_KEY)) missing.push("OPENROUTER_API_KEY");

    if (missing.length > 0) {
        throw new Error(
            `Missing AI credentials: configure either unified gateway (LLM_BASE_URL + LLM_API_KEY) or legacy provider keys (${missing.join(", ")}).`,
        );
    }
}

if (process.env["VITEST"] == null) {
    validateAiProviderEnv(env);
}
