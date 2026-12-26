import { isPreviewHostname } from "@autonoma/types";
import { env } from "env";

/**
 * The API origin for data-plane calls and auth endpoints.
 * Localhost and per-PR previews reach the API cross-origin at VITE_API_URL.
 * Self-hosted deployments default to VITE_API_URL when configured, otherwise
 * the current window origin so single-host reverse-proxy setups work cleanly.
 */
export function getApiOrigin(): string {
    const isPreview = isPreviewHostname(window.location.hostname, env.VITE_INTERNAL_DOMAIN);
    const isLocalhost = window.location.hostname === "localhost";
    return isPreview || isLocalhost ? env.VITE_API_URL : (env.VITE_API_URL ?? window.location.origin);
}
