import { env } from "../env";
import { simpleCostFunction } from "./costs";
import type { ModelEntry } from "./model-entries";
import { createUnifiedOpenAIProvider } from "./providers";
import { createProxyFetch } from "./proxy-fetch";
import { type ThinkingDepth, parseThinkingDepth, thinkingDepthToReasoningEffort } from "./thinking";

export type ModelSlotName = "smart-visual" | "fast-visual" | "pointer" | "fast-text";

export interface UnifiedSlotConfig {
    model: string;
    thinking: ThinkingDepth;
}

export interface UnifiedGatewayConfig {
    baseURL: string;
    apiKey: string;
    proxyUrl?: string;
    slots: Record<ModelSlotName, UnifiedSlotConfig>;
}

export interface UnifiedGatewayEnvSource {
    LLM_BASE_URL?: string;
    LLM_API_KEY?: string;
    LLM_PROXY_URL?: string;
    HOME_EGRESS_HTTP_PROXY?: string;
    LLM_SMART_VISUAL_MODEL?: string;
    LLM_SMART_VISUAL_THINKING?: string;
    LLM_FAST_VISUAL_MODEL?: string;
    LLM_FAST_VISUAL_THINKING?: string;
    LLM_POINTER_MODEL?: string;
    LLM_POINTER_THINKING?: string;
    LLM_FAST_TEXT_MODEL?: string;
    LLM_FAST_TEXT_THINKING?: string;
}

function trimToUndefined(value: string | undefined): string | undefined {
    const trimmed = value?.trim();
    return trimmed != null && trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Default per-slot model and thinking depth recommendations verified against
 * OpenAI-compatible gateways (e.g. CLIProxyAPI at `https://cli.85718571.xyz/v1`):
 * - `smart-visual`: primary visual planning & verdict (medium thinking for accuracy)
 * - `fast-visual`: frequent visual checks (`off` requests minimum thinking via `reasoning_effort: "none"`; actual floor depends on gateway/model)
 * - `pointer`: per-step element grounding (`off` requests minimum thinking via `reasoning_effort: "none"`; actual floor depends on gateway/model)
 * - `fast-text`: lightweight text extraction & assertion splitting (`reasoning_effort` is omitted for models like `deepseek`)
 */
export const UNIFIED_SLOT_DEFAULTS: Record<ModelSlotName, UnifiedSlotConfig> = {
    "smart-visual": {
        model: "gemini-4-neon",
        thinking: "medium",
    },
    "fast-visual": {
        model: "gemini-3.8-flash",
        thinking: "off",
    },
    pointer: {
        model: "gemini-3.8-flash",
        thinking: "off",
    },
    "fast-text": {
        model: "deepseek",
        thinking: "low",
    },
};

const ZERO_COST_FALLBACK = simpleCostFunction({
    inputCostPerM: 0,
    outputCostPerM: 0,
});

export function isUnifiedGatewayConfigured(source: UnifiedGatewayEnvSource = env): boolean {
    return trimToUndefined(source.LLM_BASE_URL) != null && trimToUndefined(source.LLM_API_KEY) != null;
}

export function resolveUnifiedSlotConfigs(
    source: UnifiedGatewayEnvSource = env,
): Record<ModelSlotName, UnifiedSlotConfig> {
    return {
        "smart-visual": {
            model: trimToUndefined(source.LLM_SMART_VISUAL_MODEL) ?? UNIFIED_SLOT_DEFAULTS["smart-visual"].model,
            thinking: parseThinkingDepth(
                source.LLM_SMART_VISUAL_THINKING,
                UNIFIED_SLOT_DEFAULTS["smart-visual"].thinking,
            ),
        },
        "fast-visual": {
            model: trimToUndefined(source.LLM_FAST_VISUAL_MODEL) ?? UNIFIED_SLOT_DEFAULTS["fast-visual"].model,
            thinking: parseThinkingDepth(
                source.LLM_FAST_VISUAL_THINKING,
                UNIFIED_SLOT_DEFAULTS["fast-visual"].thinking,
            ),
        },
        pointer: {
            model: trimToUndefined(source.LLM_POINTER_MODEL) ?? UNIFIED_SLOT_DEFAULTS.pointer.model,
            thinking: parseThinkingDepth(source.LLM_POINTER_THINKING, UNIFIED_SLOT_DEFAULTS.pointer.thinking),
        },
        "fast-text": {
            model: trimToUndefined(source.LLM_FAST_TEXT_MODEL) ?? UNIFIED_SLOT_DEFAULTS["fast-text"].model,
            thinking: parseThinkingDepth(source.LLM_FAST_TEXT_THINKING, UNIFIED_SLOT_DEFAULTS["fast-text"].thinking),
        },
    };
}

export function resolveUnifiedGatewayConfig(source: UnifiedGatewayEnvSource = env): UnifiedGatewayConfig {
    const baseURL = trimToUndefined(source.LLM_BASE_URL);
    const apiKey = trimToUndefined(source.LLM_API_KEY);

    if (baseURL == null || apiKey == null) {
        throw new Error("Unified LLM gateway is not configured: both LLM_BASE_URL and LLM_API_KEY are required.");
    }

    const proxyUrl = trimToUndefined(source.LLM_PROXY_URL) ?? trimToUndefined(source.HOME_EGRESS_HTTP_PROXY);

    return {
        baseURL,
        apiKey,
        proxyUrl,
        slots: resolveUnifiedSlotConfigs(source),
    };
}

/**
 * Create the 4 engine model slot entries backed by a single OpenAI-compatible gateway.
 * Each slot can independently specify its model ID and thinking depth.
 *
 * OpenAI-compatible gateway slots intentionally omit `createUploader` (rather than attaching
 * `InlineMp4VideoUploader`) so callers never trigger `UnsupportedFunctionalityError("video/mp4")`,
 * and disable `strictJsonSchema` for broad compatibility with gateway-backed models.
 */
export function createUnifiedSlotEntries(
    config: UnifiedGatewayConfig = resolveUnifiedGatewayConfig(),
): Record<ModelSlotName, ModelEntry> {
    const fetchFn = config.proxyUrl != null ? createProxyFetch(config.proxyUrl) : undefined;
    const provider = createUnifiedOpenAIProvider(config.baseURL, config.apiKey, fetchFn);

    const buildEntry = (slot: ModelSlotName): ModelEntry => {
        const slotConfig = config.slots[slot];
        return {
            createModel: () => provider.getModel(slotConfig.model),
            pricing: ZERO_COST_FALLBACK,
            defaultReasoning: thinkingDepthToReasoningEffort(slotConfig.thinking),
            defaultProviderOptions: {
                openai: {
                    strictJsonSchema: false,
                },
            },
        };
    };

    return {
        "smart-visual": buildEntry("smart-visual"),
        "fast-visual": buildEntry("fast-visual"),
        pointer: buildEntry("pointer"),
        "fast-text": buildEntry("fast-text"),
    };
}
