import { base64PrivateKey } from "@autonoma/github/schemas";
import { env as previewkitJobsEnv } from "@autonoma/k8s/previewkit-jobs/env";
import { env as loggerEnv } from "@autonoma/logger/env";
import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";

export const env = createEnv({
    extends: [loggerEnv, previewkitJobsEnv],
    server: {
        SENTRY_DSN_WORKER_GENERAL: z.string().optional(),
        POSTHOG_KEY: z.string().optional(),
        POSTHOG_HOST: z.string().optional().default("https://us.i.posthog.com"),
        SCENARIO_ENCRYPTION_KEY: z.string().min(1),
        TESTING: z.stringbool().default(false),
        LOCAL_DEV: z.stringbool().default(false),
        GITHUB_APP_DISABLED: z.stringbool().default(false),
        GITHUB_APP_ID: z.string().min(1).optional(),
        GITHUB_APP_PRIVATE_KEY: base64PrivateKey.optional(),
        GITHUB_APP_WEBHOOK_SECRET: z.string().min(1).optional(),
        GITHUB_APP_SLUG: z.string().min(1).optional(),
    },
    runtimeEnv: process.env,
    emptyStringAsUndefined: true,
    // Every other worker and package does this. Without it, any test whose import graph
    // reaches this file dies at module load on secrets CI has no reason to hold.
    skipValidation: process.env.TESTING === "true",
});

function assertGitHubCredentialsWhenEnabled(): void {
    if (env.TESTING || env.LOCAL_DEV || env.GITHUB_APP_DISABLED) return;
    const missing: string[] = [];
    if (env.GITHUB_APP_ID == null) missing.push("GITHUB_APP_ID");
    if (env.GITHUB_APP_PRIVATE_KEY == null) missing.push("GITHUB_APP_PRIVATE_KEY");
    if (env.GITHUB_APP_WEBHOOK_SECRET == null) missing.push("GITHUB_APP_WEBHOOK_SECRET");
    if (env.GITHUB_APP_SLUG == null) missing.push("GITHUB_APP_SLUG");
    if (missing.length > 0) {
        throw new Error(
            `Missing GitHub app credentials: ${missing.join(", ")}. Set them, or set LOCAL_DEV=true or GITHUB_APP_DISABLED=true.`,
        );
    }
}

assertGitHubCredentialsWhenEnabled();

export function getScenarioEncryptionKey(): string {
    return env.SCENARIO_ENCRYPTION_KEY;
}
