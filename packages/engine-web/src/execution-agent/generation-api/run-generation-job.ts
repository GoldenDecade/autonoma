import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { CostCollector } from "@autonoma/ai";
import { db } from "@autonoma/db";
import { GenerationPersister, createWebEngineModelRegistry } from "@autonoma/engine";
import { type ScreenResolution, setScreenshotConfig } from "@autonoma/image";
import { type Logger, logger as rootLogger } from "@autonoma/logger";
import { S3Storage } from "@autonoma/storage";
import type { Browser, BrowserContext, Page } from "playwright";
import { WebInstaller, env } from "../../platform";
import { DEFAULT_VIEWPORT, connectBrowser } from "../../platform/connect-browser";
import { optimizeRecording } from "../../platform/optimize-recording";
import { createWebAgentFactory } from "../web-agent";
import type { WebCommandSpec } from "../web-agent";
import { WebGenerationAPIRunner } from "./web-generation-api-runner";

const VIDEO_EXTENSION = "webm";
const MOBILE_VIEWPORT: ScreenResolution = { width: 390, height: 844 };
const MOBILE_DEVICE_SCALE_FACTOR = 2;
const VIEWPORT_HEADER = "x-autonoma-viewport";
const MOBILE_PATH_PATTERN = /(?:^|\/)(?:m|go)(?:\/|$)/;
const DEFAULT_LOCALE = "zh-CN";
const DEFAULT_TIMEZONE_ID = "Asia/Shanghai";
const MAX_RUNTIME_TELEMETRY_ENTRIES = 20;
const MAX_TELEMETRY_TEXT_LENGTH = 240;

interface DeploymentContextConfig {
    webhookHeaders?: Record<string, string>;
    deploymentUrl?: string;
}

interface ViewportConfig {
    viewport: ScreenResolution;
    isMobile: boolean;
}

interface RuntimeTelemetryEntry {
    kind: "pageerror" | "console_error" | "http_error";
    detail: string;
    url?: string;
    status?: number;
}

function isStringRecord(value: unknown): value is Record<string, string> {
    if (value == null || typeof value !== "object" || Array.isArray(value)) return false;
    return Object.values(value).every((v) => typeof v === "string");
}

function getHeaderIgnoreCase(headers: Record<string, string> | undefined, targetName: string): string | undefined {
    if (headers == null) return undefined;
    const lowerTarget = targetName.toLowerCase();
    for (const [key, value] of Object.entries(headers)) {
        if (key.toLowerCase() === lowerTarget) return value;
    }
    return undefined;
}

function isMobilePath(rawUrl: string | undefined, logger: Logger): boolean {
    if (rawUrl == null || rawUrl.trim().length === 0) return false;
    try {
        return MOBILE_PATH_PATTERN.test(new URL(rawUrl).pathname);
    } catch (error) {
        logger.debug("Failed to parse target URL while checking mobile viewport path", {
            extra: { hasUrlOverride: true },
            err: error,
        });
        return rawUrl.includes("/m/") || rawUrl.includes("/go/");
    }
}

function selectViewportConfig(
    webhookHeaders: Record<string, string> | undefined,
    targetUrl: string | undefined,
    logger: Logger,
): ViewportConfig {
    const requestedViewport = getHeaderIgnoreCase(webhookHeaders, VIEWPORT_HEADER)?.trim().toLowerCase();
    if (requestedViewport === "mobile" || isMobilePath(targetUrl, logger)) {
        return { viewport: MOBILE_VIEWPORT, isMobile: true };
    }
    return { viewport: DEFAULT_VIEWPORT, isMobile: false };
}

function sanitizeTelemetryUrl(rawUrl: string, logger: Logger): string {
    try {
        const parsed = new URL(rawUrl);
        return `${parsed.origin}${parsed.pathname}`;
    } catch (error) {
        logger.debug("Failed to parse telemetry URL; stripping query and fragment manually", { err: error });
        const stripped = rawUrl.split("?")[0]?.split("#")[0] ?? rawUrl;
        return stripped.slice(0, MAX_TELEMETRY_TEXT_LENGTH);
    }
}

function sanitizeTelemetryText(text: string): string {
    const withoutQuery = text.replace(/(\bhttps?:\/\/[^\s?#]+)[?#][^\s]*/gi, "$1");
    const redacted = withoutQuery
        .replace(/(bearer\s+)[^\s]+/gi, "$1***")
        .replace(
            /((?:token|access_token|refresh_token|api[_-]?key|password|secret|cookie|set-cookie|authorization)\s*[=:]\s*)[^\s&,;]+/gi,
            "$1***",
        );
    return redacted.slice(0, MAX_TELEMETRY_TEXT_LENGTH);
}

function attachRuntimeTelemetry(browserContext: BrowserContext, logger: Logger) {
    const entries: RuntimeTelemetryEntry[] = [];
    const observedPages = new WeakSet<Page>();
    let totalCount = 0;

    const record = (entry: RuntimeTelemetryEntry) => {
        totalCount += 1;
        if (entries.length < MAX_RUNTIME_TELEMETRY_ENTRIES) {
            entries.push(entry);
        }
    };

    const attachToPage = (page: Page) => {
        if (observedPages.has(page)) return;
        observedPages.add(page);

        page.on("pageerror", (error) => {
            try {
                record({
                    kind: "pageerror",
                    detail: sanitizeTelemetryText(error.message),
                    url: sanitizeTelemetryUrl(page.url(), logger),
                });
            } catch (listenerError) {
                logger.debug("Failed to record pageerror telemetry", { err: listenerError });
            }
        });

        page.on("console", (message) => {
            try {
                if (message.type() !== "error") return;
                record({
                    kind: "console_error",
                    detail: sanitizeTelemetryText(message.text()),
                    url: sanitizeTelemetryUrl(page.url(), logger),
                });
            } catch (listenerError) {
                logger.debug("Failed to record console error telemetry", { err: listenerError });
            }
        });

        page.on("response", (response) => {
            try {
                const status = response.status();
                if (status < 400) return;
                record({
                    kind: "http_error",
                    detail: `${response.request().method()} ${status}`,
                    url: sanitizeTelemetryUrl(response.url(), logger),
                    status,
                });
            } catch (listenerError) {
                logger.debug("Failed to record HTTP error telemetry", { err: listenerError });
            }
        });
    };

    for (const page of browserContext.pages()) {
        attachToPage(page);
    }
    browserContext.on("page", attachToPage);

    return {
        getSummary() {
            return {
                totalCount,
                droppedCount: Math.max(0, totalCount - entries.length),
                entries,
            };
        },
    };
}

async function resolveDeploymentContext(testGenerationId: string): Promise<DeploymentContextConfig> {
    const generation = await db.testGeneration.findUnique({
        where: { id: testGenerationId },
        select: {
            snapshot: {
                select: {
                    branch: {
                        select: {
                            deployment: {
                                select: {
                                    webhookHeaders: true,
                                    webDeployment: { select: { url: true } },
                                },
                            },
                        },
                    },
                },
            },
        },
    });

    const deployment = generation?.snapshot.branch.deployment;
    const webhookHeaders = deployment?.webhookHeaders;
    return {
        webhookHeaders: isStringRecord(webhookHeaders) ? webhookHeaders : undefined,
        deploymentUrl: deployment?.webDeployment?.url,
    };
}

export async function runWebGenerationJob(testGenerationId: string, urlOverride?: string, sdkUrlOverride?: string) {
    const logger = rootLogger.child({ name: "run-generation-job", testGenerationId });

    const storageProvider = S3Storage.createFromEnv();
    const generationPersister = new GenerationPersister<WebCommandSpec>({
        db,
        storageProvider,
        testGenerationId,
        videoExtension: VIDEO_EXTENSION,
        optimizeVideo: (videoPath) => optimizeRecording(videoPath, logger),
    });

    let runner: WebGenerationAPIRunner | undefined;
    let installer: WebInstaller | undefined;
    let browser: Browser | undefined;
    let videoTmpDir: string | undefined;
    let telemetry: ReturnType<typeof attachRuntimeTelemetry> | undefined;

    try {
        const { webhookHeaders: extraHTTPHeaders, deploymentUrl } = await resolveDeploymentContext(testGenerationId);
        const targetUrl = urlOverride ?? deploymentUrl;
        const { viewport, isMobile } = selectViewportConfig(extraHTTPHeaders, targetUrl, logger);

        logger.info("Resolved deployment configuration for browser context", {
            extra: {
                headerCount: extraHTTPHeaders != null ? Object.keys(extraHTTPHeaders).length : 0,
                viewport,
                isMobile,
                hasTargetUrl: targetUrl != null,
            },
        });

        setScreenshotConfig({
            screenResolution: viewport,
            architecture: "web",
        });

        videoTmpDir = mkdtempSync(path.join(os.tmpdir(), "autonoma-video-"));
        browser = await connectBrowser();
        const browserContext = await browser.newContext({
            viewport,
            isMobile: isMobile ? true : undefined,
            hasTouch: isMobile ? true : undefined,
            deviceScaleFactor: isMobile ? MOBILE_DEVICE_SCALE_FACTOR : undefined,
            locale: DEFAULT_LOCALE,
            timezoneId: DEFAULT_TIMEZONE_ID,
            // Pin recording dimensions to the chosen viewport so Playwright does not shrink it to 800x800.
            recordVideo: { dir: videoTmpDir, size: viewport },
            extraHTTPHeaders,
        });

        telemetry = attachRuntimeTelemetry(browserContext, logger);

        installer = new WebInstaller(browser, browserContext, {
            handleNativeDialogs: env.NATIVE_DIALOGS_ENABLED,
            drawCursorOverlay: env.CURSOR_OVERLAY_ENABLED,
        });

        const costCollector = new CostCollector();
        const models = createWebEngineModelRegistry(costCollector);
        runner = new WebGenerationAPIRunner({
            storageProvider,
            installer,
            executionAgentFactory: createWebAgentFactory(models),
            videoExtension: VIDEO_EXTENSION,
            generationPersister,
            costCollector,
            urlOverride,
            sdkUrlOverride,
        });

        await runner.runGeneration();
        logger.info("Generation job completed");
    } catch (error) {
        logger.error("Generation job failed", error);

        try {
            await generationPersister.markFailed(error);
        } catch (markFailedError) {
            logger.error("Failed to mark generation as failed", markFailedError);
        }

        throw error;
    } finally {
        if (telemetry != null) {
            const summary = telemetry.getSummary();
            if (summary.totalCount > 0) {
                logger.warn("Captured browser runtime errors during generation run", { extra: summary });
            } else {
                logger.info("No browser runtime errors captured during generation run", { extra: summary });
            }
        }

        try {
            await runner?.cleanupUploadFiles();
        } catch (error) {
            logger.error("Failed to cleanup tmp upload files", error);
        }

        if (installer != null) {
            try {
                await installer.cleanup();
            } catch (error) {
                logger.error("Failed to cleanup installer", error);
            }
        } else if (browser != null) {
            try {
                await browser.close();
            } catch (error) {
                logger.error("Failed to close browser after setup error", error);
            }
        }

        if (videoTmpDir != null) {
            try {
                rmSync(videoTmpDir, { recursive: true, force: true });
            } catch (error) {
                logger.warn("Failed to cleanup video temp dir", { extra: { videoTmpDir }, err: error });
            }
        }

        try {
            mkdirSync("/tmp/flag", { recursive: true });
            writeFileSync("/tmp/flag/done", "");
        } catch (error) {
            logger.error("Failed to write flag file", error);
        }
    }
}
