import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CostCollector } from "@autonoma/ai";
import {
    LocalRunner,
    createWebEngineModelRegistry,
    evaluateLocalExecutionOutcome,
} from "@autonoma/engine";
import { setScreenshotConfig } from "@autonoma/image";
import { logger as rootLogger } from "@autonoma/logger";
import { chromium } from "playwright";
import { type WebApplicationData, type WebContext, WebInstaller, env } from "../../platform";
import { type WebCommandSpec, createWebAgentFactory } from "../web-agent";
import { printCostSummary } from "./cost-summary";

const DEFAULT_VIEWPORT = { width: 1920, height: 1080 };

export async function main(testCasePath: string): Promise<0 | 1> {
    const logger = rootLogger.child({ name: "run-execution" });

    setScreenshotConfig({
        screenResolution: DEFAULT_VIEWPORT,
        architecture: "web",
    });

    logger.debug("Launching browser");
    const browser = await chromium.launch({ headless: env.HEADLESS === "true" });
    const browserContext = await browser.newContext({
        viewport: DEFAULT_VIEWPORT,
        recordVideo: { dir: os.tmpdir(), size: DEFAULT_VIEWPORT },
    });
    const installer = new WebInstaller(browser, browserContext, {
        handleNativeDialogs: env.NATIVE_DIALOGS_ENABLED,
        drawCursorOverlay: env.CURSOR_OVERLAY_ENABLED,
    });

    const costCollector = new CostCollector();

    try {
        const runner = new LocalRunner<WebCommandSpec, WebApplicationData, WebContext>({
            installer,
            executionAgentFactory: createWebAgentFactory(createWebEngineModelRegistry(costCollector)),
            eventHandlers: {
                beforeStep: async () => {},
                attempt: async () => {},
                frame: async () => {},
            },
            videoExtension: "webm",
        });

        const executionResult = await runner.runLocalExecution(testCasePath);
        const outcome = evaluateLocalExecutionOutcome(executionResult);

        logger.info("Local execution outcome", {
            verdict: outcome.verdict,
            exitCode: outcome.exitCode,
            success: executionResult.success,
            finishReason: executionResult.finishReason,
            reasoning: outcome.reason,
        });

        if (!outcome.passed) {
            console.error(`Local execution ${outcome.verdict}: ${outcome.reason}`);
        }

        return outcome.exitCode;
    } finally {
        try {
            await installer.cleanup();
        } catch (error) {
            logger.fatal("Failed to cleanup browser", error);
        }
        await printCostSummary(costCollector);
    }
}

const isDirectExecution =
    process.argv[1] != null && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
    const args = process.argv.slice(2);
    if (args.length !== 1) {
        console.error("Usage: tsx src/execution-agent/local-dev/run-execution.ts <test-case-file>");
        process.exit(1);
    }

    // biome-ignore lint/style/noNonNullAssertion: Length === 1
    const testCasePath = args[0]!;
    main(testCasePath)
        .then((exitCode) => {
            if (exitCode !== 0) {
                process.exit(exitCode);
            }
        })
        .catch((error) => {
            console.error("Unhandled error:", error);
            process.exit(1);
        });
}
