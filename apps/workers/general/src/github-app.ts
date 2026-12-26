import { type GitHubApp, LocalDevGitHubApp, OctokitGitHubApp } from "@autonoma/github";
import { logger } from "@autonoma/logger";
import { env } from "./env";

declare global {
    // eslint-disable-next-line no-var
    var __generalGitHubApp: GitHubApp | undefined;
}

/**
 * The worker's GitHub App client, built from its env credentials. Reads a `globalThis` override first so integration
 * tests can substitute a `FakeGitHubApp` without a network - the same seam `@autonoma/db` uses for `globalThis.prisma`.
 */
export function getGitHubApp(): GitHubApp {
    if (globalThis.__generalGitHubApp != null) return globalThis.__generalGitHubApp;

    if (env.LOCAL_DEV || env.GITHUB_APP_DISABLED) {
        logger.info("GitHub App disabled - using LocalDevGitHubApp", {
            localDev: env.LOCAL_DEV,
            githubAppDisabled: env.GITHUB_APP_DISABLED,
        });
        globalThis.__generalGitHubApp = new LocalDevGitHubApp();
        return globalThis.__generalGitHubApp;
    }

    const appId = env.GITHUB_APP_ID;
    const privateKey = env.GITHUB_APP_PRIVATE_KEY;
    const webhookSecret = env.GITHUB_APP_WEBHOOK_SECRET;
    const appSlug = env.GITHUB_APP_SLUG;
    if (appId == null || privateKey == null || webhookSecret == null || appSlug == null) {
        throw new Error(
            "Missing GitHub app credentials. Set GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY, GITHUB_APP_WEBHOOK_SECRET, and GITHUB_APP_SLUG, or set LOCAL_DEV=true or GITHUB_APP_DISABLED=true.",
        );
    }

    globalThis.__generalGitHubApp = new OctokitGitHubApp({
        appId,
        privateKey,
        webhookSecret,
        appSlug,
    });
    return globalThis.__generalGitHubApp;
}
