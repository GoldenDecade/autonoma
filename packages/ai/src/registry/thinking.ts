import type { ModelReasoningEffort } from "./options";

export type ThinkingDepth = "off" | "low" | "medium" | "high";

export const THINKING_DEPTH_VALUES = ["off", "low", "medium", "high"] as const;

/**
 * Normalize user-facing thinking depth ("off" | "none" | "low" | "medium" | "high")
 * to {@link ModelReasoningEffort} ("none" | "low" | "medium" | "high").
 */
export function thinkingDepthToReasoningEffort(depth: ThinkingDepth | ModelReasoningEffort): ModelReasoningEffort {
    return depth === "off" ? "none" : depth;
}

/**
 * Normalize raw env/config string into a canonical {@link ThinkingDepth}.
 * Accepts "none" as an alias of "off".
 */
export function parseThinkingDepth(raw: string | undefined, fallback: ThinkingDepth): ThinkingDepth {
    if (raw == null || raw.trim() === "") return fallback;
    const normalized = raw.trim().toLowerCase();
    if (normalized === "none" || normalized === "off") return "off";
    if (normalized === "low" || normalized === "medium" || normalized === "high") return normalized;
    throw new Error(`Invalid thinking depth "${raw}". Expected one of: off, none, low, medium, high.`);
}

/**
 * Model IDs whose thinking depth is already baked into the model alias on CLIProxyAPI
 * (e.g. `gemini-4-neon-high`, `gemini-4-hydrogen-low`) or via bracket syntax (`model(low)`).
 * Sending an extra `reasoning_effort` field would conflict with the explicit alias.
 */
const FIXED_VARIANT_SUFFIX_RE = /(?:^|[-_])(none|off|minimal|low|medium|high|xhigh|max)$|\([^)]+\)$/i;

/**
 * Models known not to accept OpenAI `reasoning_effort` (TTS, audio, image generation,
 * non-reasoning wrappers, and gateway aliases that reject the parameter).
 * Omitting the parameter prevents 400 validation errors.
 */
const NO_REASONING_PARAM_RE = /(?:^|\/)(?:lyria|medgemma|v0-|gemini-nano-banana|gpt-sol$|qwen|deepseek)|-tts$/i;

/**
 * Gemini models on OpenAI-compatible gateways (like CLIProxyAPI) accept `reasoning_effort: "none"`
 * to request minimal thinking (suppressing `reasoning_content`; actual reasoning-token floor
 * depends on the gateway and upstream model). Other OpenAI-compatible backends (e.g. DeepSeek)
 * are safer omitting `reasoning_effort` when `off` / `none` is configured.
 */
const SUPPORTS_NONE_EFFORT_RE = /(?:^|\/)(?:gemini-|gpt-5)/i;

/**
 * Resolve the OpenAI-compatible `reasoning_effort` value for a specific model ID and
 * requested reasoning depth. Returns `undefined` when the parameter should be omitted
 * (unsupported model, fixed-variant model alias, or `none` on a backend that shouldn't
 * receive `"none"`).
 */
export function resolveOpenAIReasoningEffort(
    modelId: string | undefined,
    reasoning: ModelReasoningEffort,
): ModelReasoningEffort | undefined {
    const id = modelId?.trim();
    if (id == null || id === "") {
        return reasoning === "none" ? undefined : reasoning;
    }

    if (NO_REASONING_PARAM_RE.test(id)) {
        return undefined;
    }

    if (FIXED_VARIANT_SUFFIX_RE.test(id)) {
        return undefined;
    }

    if (reasoning === "none") {
        return SUPPORTS_NONE_EFFORT_RE.test(id) ? "none" : undefined;
    }

    return reasoning;
}
