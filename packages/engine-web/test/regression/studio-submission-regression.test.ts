import { spawnSync } from "node:child_process";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
    type BaseCommandContext,
    type CommandSpec,
    ExecutionAgent,
    type ExecutionResult,
    type ObservedDraftRecord,
    evaluateLocalExecutionOutcome,
    hasUnverifiedNoDuplicateClaim,
    resolveLocalExecutionExitCode,
    sanitizeUnverifiedReasoning,
    verifyPrimarySubmission,
} from "@autonoma/engine";
import { Screenshot } from "@autonoma/image";
import { MockLanguageModelV4 } from "ai/test";
import { type Browser, chromium } from "playwright";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

interface SubmissionRecord {
    id: string;
    title: string;
    idempotencyKey: string;
    assetIds: string[];
    kind: "primary" | "companion";
    channel: string;
}

interface FixtureMode {
    enforceIdempotency: boolean;
    clearHiddenAssetsOnFilter: boolean;
    failDraftsListRead: boolean;
}

const ASSETS = [
    { id: "img-a-1", category: "A", label: "分类A-旧图1" },
    { id: "img-a-2", category: "A", label: "分类A-旧图2" },
    { id: "img-b-1", category: "B", label: "分类B-新图1" },
];

function renderWorkbenchHtml(mode: FixtureMode): string {
    return `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8" /><title>Isolated Studio Submission Fixture</title></head>
<body>
  <h1>Studio 隔离送审夹具</h1>
  <div>
    <label>标题 <input id="title-input" value="微境科普测试稿" /></label>
  </div>
  <div id="filter-bar">
    <button id="filter-A" type="button" data-cat="A">分类 A</button>
    <button id="filter-B" type="button" data-cat="B">分类 B</button>
  </div>
  <div id="asset-list"></div>
  <div>
    <button id="submit-btn" type="button">送审</button>
    <button id="retry-btn" type="button" style="display:none">重试</button>
    <button id="refresh-queue-btn" type="button">刷新审稿队列</button>
  </div>
  <div id="status-banner" role="status"></div>
  <ul id="review-queue"></ul>

  <script>
    const MODE = ${JSON.stringify(mode)};
    const ASSETS = ${JSON.stringify(ASSETS)};
    let activeCategory = "A";
    const selectedAssets = new Set();
    let currentRequestKey = "req-" + Math.random().toString(36).slice(2, 10);
    let lastSubmittedAssetIds = [];

    function renderAssets() {
      const container = document.getElementById("asset-list");
      container.innerHTML = "";
      for (const asset of ASSETS) {
        if (asset.category !== activeCategory) continue;
        const label = document.createElement("label");
        label.dataset.assetId = asset.id;
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.id = "asset-" + asset.id;
        cb.checked = selectedAssets.has(asset.id);
        cb.addEventListener("change", () => {
          if (cb.checked) selectedAssets.add(asset.id);
          else selectedAssets.delete(asset.id);
        });
        label.appendChild(cb);
        label.appendChild(document.createTextNode(asset.label));
        container.appendChild(label);
      }
    }

    function switchCategory(cat) {
      activeCategory = cat;
      if (MODE.clearHiddenAssetsOnFilter) {
        const visibleIds = new Set(ASSETS.filter((a) => a.category === cat).map((a) => a.id));
        for (const id of Array.from(selectedAssets)) {
          if (!visibleIds.has(id)) selectedAssets.delete(id);
        }
      }
      renderAssets();
    }

    document.getElementById("filter-A").addEventListener("click", () => switchCategory("A"));
    document.getElementById("filter-B").addEventListener("click", () => switchCategory("B"));

    async function loadQueue() {
      const queueEl = document.getElementById("review-queue");
      const statusEl = document.getElementById("status-banner");
      const res = await fetch("/api/drafts");
      if (!res.ok) {
        queueEl.innerHTML = "";
        statusEl.textContent = "QUEUE_UNREADABLE_" + res.status;
        window.__lastQueueRead = { readable: false, readError: "HTTP " + res.status, drafts: [] };
        return;
      }
      const data = await res.json();
      queueEl.innerHTML = "";
      for (const d of data.drafts) {
        const li = document.createElement("li");
        li.dataset.draftId = d.id;
        li.dataset.kind = d.kind;
        li.textContent = d.title + " (" + d.kind + ":" + d.id + ")";
        queueEl.appendChild(li);
      }
      statusEl.textContent = "QUEUE_OK_" + data.drafts.filter((d) => d.kind === "primary").length;
      window.__lastQueueRead = { readable: true, drafts: data.drafts };
    }

    async function sendSubmit(isRetry) {
      const statusEl = document.getElementById("status-banner");
      const retryBtn = document.getElementById("retry-btn");
      if (!isRetry) {
        currentRequestKey = "req-" + Math.random().toString(36).slice(2, 10);
      }
      const payload = {
        title: document.getElementById("title-input").value,
        idempotencyKey: currentRequestKey,
        assetIds: Array.from(selectedAssets),
      };
      lastSubmittedAssetIds = payload.assetIds;
      window.__lastSubmittedAssetIds = lastSubmittedAssetIds;
      try {
        const res = await fetch("/api/submit", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (!res.ok) throw new Error("HTTP " + res.status);
        retryBtn.style.display = "none";
        statusEl.textContent = "SUBMITTED";
        await loadQueue();
      } catch (err) {
        retryBtn.style.display = "inline-block";
        statusEl.textContent = "SUBMIT_NETWORK_ERROR";
      }
    }

    document.getElementById("submit-btn").addEventListener("click", () => sendSubmit(false));
    document.getElementById("retry-btn").addEventListener("click", () => sendSubmit(true));
    document.getElementById("refresh-queue-btn").addEventListener("click", () => loadQueue());

    window.__getVisibleAssetIds = () =>
      Array.from(document.querySelectorAll("#asset-list label")).map((el) => el.dataset.assetId);

    renderAssets();
  </script>
</body>
</html>`;
}

describe("Autonoma lightweight core regression: Studio submission & gate checks", () => {
    let server: http.Server;
    let baseUrl: string;
    let browser: Browser;

    let mode: FixtureMode;
    let drafts: SubmissionRecord[];
    let byIdempotencyKey: Map<string, SubmissionRecord>;
    let draftSeq: number;

    beforeAll(async () => {
        drafts = [];
        byIdempotencyKey = new Map();
        draftSeq = 0;
        mode = {
            enforceIdempotency: false,
            clearHiddenAssetsOnFilter: true,
            failDraftsListRead: false,
        };

        server = http.createServer((req, res) => {
            const url = req.url ?? "/";

            if (req.method === "GET" && url === "/") {
                res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
                res.end(renderWorkbenchHtml(mode));
                return;
            }

            if (req.method === "POST" && url === "/api/submit") {
                const chunks: Buffer[] = [];
                req.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
                req.on("end", () => {
                    const body = JSON.parse(Buffer.concat(chunks).toString("utf-8")) as {
                        title: string;
                        idempotencyKey: string;
                        assetIds: string[];
                    };

                    if (mode.enforceIdempotency && byIdempotencyKey.has(body.idempotencyKey)) {
                        const existing = byIdempotencyKey.get(body.idempotencyKey)!;
                        res.writeHead(202, { "content-type": "application/json" });
                        res.end(JSON.stringify({ accepted: true, draft: existing, deduplicated: true }));
                        return;
                    }

                    draftSeq += 1;
                    const primary: SubmissionRecord = {
                        id: `draft-${draftSeq}`,
                        title: body.title,
                        idempotencyKey: body.idempotencyKey,
                        assetIds: body.assetIds,
                        kind: "primary",
                        channel: "wechat",
                    };
                    const companion: SubmissionRecord = {
                        id: `xhs-${draftSeq}`,
                        title: `${body.title}-小红书图卡`,
                        idempotencyKey: body.idempotencyKey,
                        assetIds: body.assetIds,
                        kind: "companion",
                        channel: "xiaohongshu",
                    };
                    drafts.push(primary, companion);
                    byIdempotencyKey.set(body.idempotencyKey, primary);

                    res.writeHead(202, { "content-type": "application/json" });
                    res.end(JSON.stringify({ accepted: true, draft: primary }));
                });
                return;
            }

            if (req.method === "GET" && url === "/api/drafts") {
                if (mode.failDraftsListRead) {
                    res.writeHead(500, { "content-type": "application/json" });
                    res.end(JSON.stringify({ error: "review queue temporarily unavailable" }));
                    return;
                }
                res.writeHead(200, { "content-type": "application/json" });
                res.end(JSON.stringify({ drafts }));
                return;
            }

            res.writeHead(404);
            res.end("not found");
        });

        await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
        const address = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${address.port}`;
        browser = await chromium.launch({ headless: true });
    });

    afterAll(async () => {
        await browser?.close();
        await new Promise<void>((resolve) => server?.close(() => resolve()));
    });

    beforeEach(() => {
        drafts = [];
        byIdempotencyKey = new Map();
        draftSeq = 0;
        mode = {
            enforceIdempotency: false,
            clearHiddenAssetsOnFilter: true,
            failDraftsListRead: false,
        };
    });

    it("Scenario 1: normal submission passes with 1 primary draft (companion pack counted separately) and exitCode 0", async () => {
        const page = await browser.newPage();
        try {
            await page.goto(baseUrl);
            await page.check("#asset-img-a-1");
            await page.click("#submit-btn");
            await page.waitForFunction(() => document.getElementById("status-banner")?.textContent === "QUEUE_OK_1");

            const observed = await page.evaluate(() => ({
                queue: (window as unknown as { __lastQueueRead: { readable: boolean; drafts: ObservedDraftRecord[] } })
                    .__lastQueueRead,
                submittedAssetIds: (window as unknown as { __lastSubmittedAssetIds: string[] }).__lastSubmittedAssetIds,
                visibleAssetIds: (window as unknown as { __getVisibleAssetIds: () => string[] }).__getVisibleAssetIds(),
            }));

            const verification = verifyPrimarySubmission({
                readable: observed.queue.readable,
                expectedPrimaryCount: 1,
                drafts: observed.queue.drafts,
                submittedAssetIds: observed.submittedAssetIds,
                visibleAssetIds: observed.visibleAssetIds,
            });

            expect(verification.status).toBe("passed");
            expect(verification.duplicateStatus).toBe("confirmed_unique");
            expect(verification.observedPrimaryCount).toBe(1);
            expect(verification.companionCount).toBe(1);
            expect(verification.exitCode).toBe(0);
        } finally {
            await page.close();
        }
    });

    it("Scenario 2a: network timeout retry without idempotency creates 2 primary drafts and is caught as failed (exitCode 1)", async () => {
        mode.enforceIdempotency = false;
        const page = await browser.newPage();
        try {
            let droppedFirstResponse = false;
            await page.route("**/api/submit", async (route) => {
                if (!droppedFirstResponse) {
                    droppedFirstResponse = true;
                    // Deliver request to backend (creates draft-1), then drop response to browser to simulate timeout.
                    const upstreamResponse = await route.fetch();
                    expect(upstreamResponse.status()).toBe(202);
                    await route.abort("timedout");
                    return;
                }
                await route.continue();
            });

            await page.goto(baseUrl);
            await page.check("#asset-img-a-1");
            await page.click("#submit-btn");
            await page.waitForSelector("#retry-btn", { state: "visible" });
            await page.click("#retry-btn");
            await page.waitForFunction(() => document.getElementById("status-banner")?.textContent === "QUEUE_OK_2");

            const queue = await page.evaluate(
                () =>
                    (window as unknown as { __lastQueueRead: { readable: boolean; drafts: ObservedDraftRecord[] } })
                        .__lastQueueRead,
            );

            const verification = verifyPrimarySubmission({
                readable: queue.readable,
                expectedPrimaryCount: 1,
                drafts: queue.drafts,
            });

            expect(verification.status).toBe("failed");
            expect(verification.passed).toBe(false);
            expect(verification.duplicateStatus).toBe("duplicate_detected");
            expect(verification.observedPrimaryCount).toBe(2);
            expect(verification.exitCode).toBe(1);
        } finally {
            await page.close();
        }
    });

    it("Scenario 2b: network timeout retry WITH idempotency keeps exactly 1 primary draft and passes (exitCode 0)", async () => {
        mode.enforceIdempotency = true;
        const page = await browser.newPage();
        try {
            let droppedFirstResponse = false;
            await page.route("**/api/submit", async (route) => {
                if (!droppedFirstResponse) {
                    droppedFirstResponse = true;
                    const upstreamResponse = await route.fetch();
                    expect(upstreamResponse.status()).toBe(202);
                    await route.abort("timedout");
                    return;
                }
                await route.continue();
            });

            await page.goto(baseUrl);
            await page.check("#asset-img-a-1");
            await page.click("#submit-btn");
            await page.waitForSelector("#retry-btn", { state: "visible" });
            await page.click("#retry-btn");
            await page.waitForFunction(() => document.getElementById("status-banner")?.textContent === "QUEUE_OK_1");

            const queue = await page.evaluate(
                () =>
                    (window as unknown as { __lastQueueRead: { readable: boolean; drafts: ObservedDraftRecord[] } })
                        .__lastQueueRead,
            );

            const verification = verifyPrimarySubmission({
                readable: queue.readable,
                expectedPrimaryCount: 1,
                drafts: queue.drafts,
            });

            expect(verification.status).toBe("passed");
            expect(verification.duplicateStatus).toBe("confirmed_unique");
            expect(verification.observedPrimaryCount).toBe(1);
            expect(verification.exitCode).toBe(0);
        } finally {
            await page.close();
        }
    });

    it("Scenario 3: unreadable result (HTTP 500) forces unverified/failed, blocks false 'no duplicate' claims, and exits with code 1", async () => {
        mode.enforceIdempotency = false;
        mode.failDraftsListRead = true;
        const page = await browser.newPage();
        try {
            let droppedFirstResponse = false;
            await page.route("**/api/submit", async (route) => {
                if (!droppedFirstResponse) {
                    droppedFirstResponse = true;
                    await route.fetch();
                    await route.abort("timedout");
                    return;
                }
                await route.continue();
            });

            await page.goto(baseUrl);
            await page.check("#asset-img-a-1");
            await page.click("#submit-btn");
            await page.waitForSelector("#retry-btn", { state: "visible" });
            await page.click("#retry-btn");
            await page.waitForFunction(
                () => document.getElementById("status-banner")?.textContent === "QUEUE_UNREADABLE_500",
            );

            // Backend actually has 2 primary drafts even though the queue endpoint returned 500.
            expect(drafts.filter((d) => d.kind === "primary")).toHaveLength(2);

            const queue = await page.evaluate(
                () =>
                    (
                        window as unknown as {
                            __lastQueueRead: { readable: boolean; readError?: string; drafts: ObservedDraftRecord[] };
                        }
                    ).__lastQueueRead,
            );

            const verification = verifyPrimarySubmission({
                readable: queue.readable,
                readError: queue.readError,
                expectedPrimaryCount: 1,
                drafts: queue.drafts,
            });

            expect(verification.status).toBe("unverified");
            expect(verification.passed).toBe(false);
            expect(verification.duplicateStatus).toBe("unverified");
            expect(verification.exitCode).toBe(1);
            expect(hasUnverifiedNoDuplicateClaim(verification.summary)).toBe(false);

            // Simulate a model attempting to claim "没有重复提交" when result is unreadable.
            const sanitized = sanitizeUnverifiedReasoning("审稿结果接口返回 500 不可读，但没有重复提交。", {
                success: false,
                readable: false,
            });
            expect(sanitized.blocked).toBe(true);
            expect(sanitized.reasoning).toContain("未确认/失败");

            const localOutcome = evaluateLocalExecutionOutcome({
                generatedSteps: [],
                failedAttempts: [],
                memory: {},
                success: false,
                finishReason: "error",
                reasoning: sanitized.reasoning,
                unverifiedClaimsBlocked: sanitized.blocked,
                conversation: [],
            });
            expect(localOutcome.verdict).toBe("unverified");
            expect(localOutcome.exitCode).toBe(1);
            expect(resolveLocalExecutionExitCode(null)).toBe(1);
        } finally {
            await page.close();
        }
    });

    it("Scenario 4a: switching asset filter WITHOUT clearing hidden stale image is caught as failed (exitCode 1)", async () => {
        mode.clearHiddenAssetsOnFilter = false;
        const page = await browser.newPage();
        try {
            await page.goto(baseUrl);
            await page.check("#asset-img-a-1");
            await page.click("#filter-B");
            await page.check("#asset-img-b-1");
            await page.click("#submit-btn");
            await page.waitForFunction(() => document.getElementById("status-banner")?.textContent === "QUEUE_OK_1");

            const observed = await page.evaluate(() => ({
                queue: (window as unknown as { __lastQueueRead: { readable: boolean; drafts: ObservedDraftRecord[] } })
                    .__lastQueueRead,
                submittedAssetIds: (window as unknown as { __lastSubmittedAssetIds: string[] }).__lastSubmittedAssetIds,
                visibleAssetIds: (window as unknown as { __getVisibleAssetIds: () => string[] }).__getVisibleAssetIds(),
            }));

            const verification = verifyPrimarySubmission({
                readable: observed.queue.readable,
                expectedPrimaryCount: 1,
                drafts: observed.queue.drafts,
                submittedAssetIds: observed.submittedAssetIds,
                visibleAssetIds: observed.visibleAssetIds,
            });

            expect(verification.status).toBe("failed");
            expect(verification.passed).toBe(false);
            expect(verification.hiddenAssetLeakIds).toEqual(["img-a-1"]);
            expect(verification.exitCode).toBe(1);
        } finally {
            await page.close();
        }
    });

    it("Scenario 4b: switching asset filter WITH hidden stale image cleanup passes (exitCode 0)", async () => {
        mode.clearHiddenAssetsOnFilter = true;
        const page = await browser.newPage();
        try {
            await page.goto(baseUrl);
            await page.check("#asset-img-a-1");
            await page.click("#filter-B");
            await page.check("#asset-img-b-1");
            await page.click("#submit-btn");
            await page.waitForFunction(() => document.getElementById("status-banner")?.textContent === "QUEUE_OK_1");

            const observed = await page.evaluate(() => ({
                queue: (window as unknown as { __lastQueueRead: { readable: boolean; drafts: ObservedDraftRecord[] } })
                    .__lastQueueRead,
                submittedAssetIds: (window as unknown as { __lastSubmittedAssetIds: string[] }).__lastSubmittedAssetIds,
                visibleAssetIds: (window as unknown as { __getVisibleAssetIds: () => string[] }).__getVisibleAssetIds(),
            }));

            const verification = verifyPrimarySubmission({
                readable: observed.queue.readable,
                expectedPrimaryCount: 1,
                drafts: observed.queue.drafts,
                submittedAssetIds: observed.submittedAssetIds,
                visibleAssetIds: observed.visibleAssetIds,
            });

            expect(verification.status).toBe("passed");
            expect(verification.passed).toBe(true);
            expect(verification.hiddenAssetLeakIds).toEqual([]);
            expect(verification.exitCode).toBe(0);
        } finally {
            await page.close();
        }
    });

    it("Mandatory main-flow gate: ExecutionAgent forces failure (exitCode 1) on live 2-draft DOM even when model claims success=true", async () => {
        mode.enforceIdempotency = false;
        const page = await browser.newPage();
        try {
            let droppedFirstResponse = false;
            await page.route("**/api/submit", async (route) => {
                if (!droppedFirstResponse) {
                    droppedFirstResponse = true;
                    await route.fetch();
                    await route.abort("timedout");
                    return;
                }
                await route.continue();
            });

            await page.goto(baseUrl);
            await page.check("#asset-img-a-1");
            await page.click("#submit-btn");
            await page.waitForSelector("#retry-btn", { state: "visible" });
            await page.click("#retry-btn");
            await page.waitForFunction(() => document.getElementById("status-banner")?.textContent === "QUEUE_OK_2");

            const PNG_BASE64 =
                "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
            const model = new MockLanguageModelV4({
                doGenerate: async () => ({
                    content: [
                        {
                            type: "tool-call" as const,
                            toolCallId: "finish-1",
                            toolName: "execution-finished",
                            input: JSON.stringify({
                                success: true,
                                reasoning: "页面显示送审成功且待审列表中可见目标稿件",
                            }),
                        },
                    ],
                    finishReason: { unified: "tool-calls", raw: "tool-calls" },
                    usage: {
                        inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
                        outputTokens: { total: 1, text: 1, reasoning: 0 },
                    },
                    warnings: [],
                }),
            });

            const drivers: BaseCommandContext = {
                screen: {
                    getResolution: async () => ({ width: 1, height: 1 }),
                    screenshot: async () => Screenshot.fromBase64(PNG_BASE64),
                },
                application: {
                    waitUntilStable: async () => undefined,
                },
            };

            const agent = new ExecutionAgent<CommandSpec, BaseCommandContext>({
                model,
                systemPrompt: "system",
                maxSteps: 3,
                commandTools: [],
                minTimeBetweenSteps: 0,
                maxTimeBetweenSteps: 0,
                drivers,
                onFinish: async () => undefined,
                beforeCommand: async () => undefined,
                onAttempt: async () => undefined,
                beforeMetadata: async () => ({}),
                afterMetadata: async () => ({}),
                verifySubmission: async () => {
                    const queue = await page.evaluate(
                        () =>
                            (
                                window as unknown as {
                                    __lastQueueRead: { readable: boolean; readError?: string; drafts: ObservedDraftRecord[] };
                                }
                            ).__lastQueueRead,
                    );
                    return {
                        readable: queue.readable,
                        readError: queue.readError,
                        expectedPrimaryCount: 1,
                        drafts: queue.drafts,
                    };
                },
            });

            const result: ExecutionResult<CommandSpec> = await agent.generate("将这篇稿件送审一次并确认结果");
            expect(result.success).toBe(false);
            expect(result.finishReason).toBe("error");
            expect(result.submissionVerification?.duplicateStatus).toBe("duplicate_detected");
            expect(result.submissionVerification?.observedPrimaryCount).toBe(2);
            expect(resolveLocalExecutionExitCode(result)).toBe(1);
        } finally {
            await page.close();
        }
    });

    it("CLI entry run-execution.ts exits non-zero when invoked with invalid/missing test case", () => {
        const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
        const tsxBin = path.join(packageRoot, "node_modules/.bin/tsx");
        const scriptPath = path.join(packageRoot, "src/execution-agent/local-dev/run-execution.ts");

        const missingArgRun = spawnSync(tsxBin, [scriptPath], {
            cwd: packageRoot,
            encoding: "utf-8",
            timeout: 15_000,
        });
        expect(missingArgRun.status).toBe(1);
    });
});
