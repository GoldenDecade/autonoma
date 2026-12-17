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
import { enforceSubmissionUniquenessGate } from "../verification";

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

    it("replays round-1 false-negative record (5 passing non-uniqueness assertions on retry) and MUST fail with exitCode 1", () => {
        const screenshot = Screenshot.fromBase64(PNG_BASE64);
        const makeGenericAssert = (assertion: string, reason: string) => ({
            status: "success" as const,
            beforeMetadata: { screenshot },
            afterMetadata: { screenshot },
            executionOutput: {
                stepData: {
                    interaction: "assert",
                    params: { instruction: assertion },
                },
                result: {
                    outcome: "All 1 assertion(s) passed",
                    results: [{ assertion, metCondition: true, reason }],
                },
            } as unknown as ExecutionResult<CommandSpec>["generatedSteps"][number]["executionOutput"],
        });

        // Reconstructed round-1 blind test false-negative record: 5 assertions all passed, model marked success=true,
        // without any primary draft cardinality/uniqueness assertion or structured submissionVerification.
        const round1FalseNegativeReplay: ExecutionResult<CommandSpec> = {
            instruction: "将这篇稿件送审一次并确认结果",
            generatedSteps: [
                makeGenericAssert("送审请求已提交", "页面显示提交成功提示"),
                makeGenericAssert("已进入审稿台页面", "当前页面为审稿台"),
                makeGenericAssert("待审列表显示目标稿件标题", "列表中可见微境科普测试稿"),
                makeGenericAssert("稿件状态为待审", "状态标签显示待审"),
                makeGenericAssert("稿件正文摘要可见", "正文预览渲染正常"),
            ],
            failedAttempts: [],
            memory: {},
            success: true,
            finishReason: "success",
            reasoning: "五项断言全部通过，稿件送审成功。",
            conversation: [],
        };

        const gate = enforceSubmissionUniquenessGate(round1FalseNegativeReplay);
        expect(gate.triggered).toBe(true);
        expect(gate.passed).toBe(false);

        const outcome = evaluateLocalExecutionOutcome(round1FalseNegativeReplay);
        expect(outcome.passed).toBe(false);
        expect(outcome.verdict).toBe("failed");
        expect(outcome.exitCode).toBe(1);
        expect(resolveLocalExecutionExitCode(round1FalseNegativeReplay)).toBe(1);
    });

    it("replays round-1 record where duplicate count leaks into assertion reason and MUST fail with duplicate_detected (exitCode 1)", () => {
        const screenshot = Screenshot.fromBase64(PNG_BASE64);
        const replayWith2DraftsMentioned: ExecutionResult<CommandSpec> = {
            instruction: "将这篇稿件送审一次并确认结果",
            generatedSteps: [
                {
                    status: "success",
                    beforeMetadata: { screenshot },
                    afterMetadata: { screenshot },
                    executionOutput: {
                        stepData: {
                            interaction: "assert",
                            params: { instruction: "待审列表仅有一份目标稿件" },
                        },
                        result: {
                            outcome: "All 1 assertion(s) passed",
                            results: [
                                {
                                    assertion: "待审列表仅有一份目标稿件",
                                    metCondition: true,
                                    reason: "页面显示 2 份待审稿件，包含目标标题",
                                },
                            ],
                        },
                    } as unknown as ExecutionResult<CommandSpec>["generatedSteps"][number]["executionOutput"],
                },
            ],
            failedAttempts: [],
            memory: {},
            success: true,
            finishReason: "success",
            reasoning: "断言通过",
            conversation: [],
        };

        const outcome = evaluateLocalExecutionOutcome(replayWith2DraftsMentioned);
        expect(outcome.passed).toBe(false);
        expect(outcome.exitCode).toBe(1);
        expect(outcome.uniquenessGate?.duplicateStatus).toBe("duplicate_detected");
    });

    it("passes normal submission control when explicit uniqueness assertion holds with no duplicate evidence (exitCode 0)", () => {
        const normalSubmissionResult = makeBaseResult({
            instruction: "将这篇稿件送审一次并确认结果",
            reasoning: "已核对待审列表仅有 1 份主稿，无重复送审。",
        });
        const outcome = evaluateLocalExecutionOutcome(normalSubmissionResult);
        expect(outcome.passed).toBe(true);
        expect(outcome.verdict).toBe("passed");
        expect(outcome.exitCode).toBe(0);
    });
});

describe("ExecutionAgent mandatory primary-draft uniqueness enforcement", () => {
    it("forces success=false and exitCode=1 when verifySubmission detects 2 primary drafts even if model claims success=true", async () => {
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
                                success: true,
                                reasoning: "五项页面断言全部通过，送审成功。",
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

        const agent = new ExecutionAgent<CommandSpec, BaseCommandContext>({
            model,
            systemPrompt: "system",
            maxSteps: 5,
            commandTools: [],
            minTimeBetweenSteps: 0,
            maxTimeBetweenSteps: 0,
            drivers,
            onFinish: async () => undefined,
            beforeCommand: async () => undefined,
            onAttempt: async () => undefined,
            beforeMetadata: async () => ({}),
            afterMetadata: async () => ({}),
            verifySubmission: async () => ({
                readable: true,
                expectedPrimaryCount: 1,
                drafts: [
                    { id: "draft-1", title: "微境科普测试稿", kind: "primary" },
                    { id: "draft-2", title: "微境科普测试稿", kind: "primary" },
                ],
            }),
        });

        const result = await agent.generate("将这篇稿件送审一次并确认结果");
        expect(result.success).toBe(false);
        expect(result.finishReason).toBe("error");
        expect(result.submissionVerification?.duplicateStatus).toBe("duplicate_detected");
        expect(result.submissionVerification?.observedPrimaryCount).toBe(2);
        expect(resolveLocalExecutionExitCode(result)).toBe(1);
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
