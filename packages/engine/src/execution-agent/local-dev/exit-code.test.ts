import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Screenshot } from "@autonoma/image";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import type { CommandSpec } from "../../commands";
import type { BaseCommandContext } from "../../platform";
import { ExecutionAgent, type ExecutionResult } from "../agent";
import type { CommandTool } from "../agent/tools/command-tool";
import { ArtifactWriter } from "../runner/artifacts";
import { evaluateLocalExecutionOutcome, resolveLocalExecutionExitCode } from "./exit-code";

const PNG_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

const FAKE_USAGE = {
    inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 1, text: 1, reasoning: 0 },
} as const;

function makePassingAssertStep(): ExecutionResult<CommandSpec>["generatedSteps"][number] {
    const screenshot = Screenshot.fromBase64(PNG_BASE64);
    return {
        status: "success",
        beforeMetadata: { screenshot },
        afterMetadata: { screenshot },
        executionOutput: {
            stepData: {
                interaction: "assert",
                params: { instruction: "exactly 1 primary draft is visible" },
            },
            result: {
                outcome: "All 1 assertion(s) passed",
                results: [
                    {
                        assertion: "exactly 1 primary draft is visible",
                        metCondition: true,
                        reason: "Counted 1 matching primary draft",
                    },
                ],
            },
        } as unknown as ExecutionResult<CommandSpec>["generatedSteps"][number]["executionOutput"],
    };
}

function makeBaseResult(overrides: Partial<ExecutionResult<CommandSpec>> = {}): ExecutionResult<CommandSpec> {
    return {
        generatedSteps: [makePassingAssertStep()],
        failedAttempts: [],
        memory: {},
        success: true,
        finishReason: "success",
        reasoning: "Verified exactly 1 primary draft",
        conversation: [],
        ...overrides,
    };
}

describe("resolveLocalExecutionExitCode & evaluateLocalExecutionOutcome", () => {
    it("returns exitCode 0 only when execution succeeded with passing assertion", () => {
        const outcome = evaluateLocalExecutionOutcome(makeBaseResult());
        expect(outcome.passed).toBe(true);
        expect(outcome.verdict).toBe("passed");
        expect(outcome.exitCode).toBe(0);
        expect(resolveLocalExecutionExitCode(makeBaseResult())).toBe(0);
    });

    it("returns exitCode 1 when result is missing or unreadable", () => {
        expect(evaluateLocalExecutionOutcome(null)).toMatchObject({
            passed: false,
            verdict: "unverified",
            exitCode: 1,
        });
        expect(resolveLocalExecutionExitCode(undefined)).toBe(1);
    });

    it("returns exitCode 1 when success is false or finishReason is not success", () => {
        expect(
            evaluateLocalExecutionOutcome(
                makeBaseResult({
                    success: false,
                    finishReason: "error",
                    reasoning: "Duplicate primary drafts detected (2 instead of 1)",
                }),
            ),
        ).toMatchObject({
            passed: false,
            verdict: "failed",
            exitCode: 1,
        });

        expect(
            evaluateLocalExecutionOutcome(
                makeBaseResult({
                    success: true,
                    finishReason: "max_steps",
                }),
            ),
        ).toMatchObject({
            passed: false,
            verdict: "failed",
            exitCode: 1,
        });
    });

    it("returns exitCode 1 when execution reports success without any passing assertion", () => {
        expect(
            evaluateLocalExecutionOutcome(
                makeBaseResult({
                    generatedSteps: [],
                }),
            ),
        ).toMatchObject({
            passed: false,
            verdict: "failed",
            exitCode: 1,
        });
    });

    it("returns exitCode 1 and unverified verdict when result is unreadable", () => {
        const outcome = evaluateLocalExecutionOutcome(
            makeBaseResult({
                success: false,
                finishReason: "error",
                reasoning: "结果不可读，审稿队列接口返回 500",
                unverifiedClaimsBlocked: true,
            }),
        );
        expect(outcome.passed).toBe(false);
        expect(outcome.verdict).toBe("unverified");
        expect(outcome.exitCode).toBe(1);
    });
});

describe("ExecutionAgent unverified claim guard + ArtifactWriter result.json", () => {
    it("blocks unverified 'no duplicate submission' claims when execution fails and writes exitCode=1 to result.json", async () => {
        let step = 0;
        const model = new MockLanguageModelV4({
            doGenerate: async () => {
                step += 1;
                return {
                    content: [
                        {
                            type: "tool-call" as const,
                            toolCallId: `finish-${step}`,
                            toolName: "execution-finished",
                            input: JSON.stringify({
                                success: false,
                                reasoning: "审稿结果页面返回 500 无法读取，但确认没有重复提交。",
                            }),
                        },
                    ],
                    finishReason: { unified: "tool-calls", raw: "tool-calls" },
                    usage: FAKE_USAGE,
                    warnings: [],
                };
            },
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

        const noCommandTools: CommandTool<CommandSpec, BaseCommandContext>[] = [];
        const agent = new ExecutionAgent<CommandSpec, BaseCommandContext>({
            model,
            systemPrompt: "system",
            maxSteps: 5,
            commandTools: noCommandTools,
            minTimeBetweenSteps: 0,
            maxTimeBetweenSteps: 0,
            drivers,
            onFinish: async () => undefined,
            beforeCommand: async () => undefined,
            onAttempt: async () => undefined,
            beforeMetadata: async () => ({}),
            afterMetadata: async () => ({}),
        });

        const result = await agent.generate("提交稿件并确认待审结果");

        expect(result.success).toBe(false);
        expect(result.finishReason).toBe("error");
        expect(result.unverifiedClaimsBlocked).toBe(true);
        expect(result.reasoning).toContain("未确认/失败");
        expect(result.reasoning).not.toMatch(/确认没有重复提交/);
        expect(resolveLocalExecutionExitCode(result)).toBe(1);

        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "autonoma-result-json-"));
        try {
            new ArtifactWriter(tmpDir, { videoExtension: "webm" }).saveAll({
                executionResult: result,
                instruction: "提交稿件并确认待审结果",
                videoPath: null,
            });
            const saved = JSON.parse(fs.readFileSync(path.join(tmpDir, "result.json"), "utf-8"));
            expect(saved.exitCode).toBe(1);
            expect(saved.verdict).toBe("unverified");
            expect(saved.unverifiedClaimsBlocked).toBe(true);
        } finally {
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }
    });
});
