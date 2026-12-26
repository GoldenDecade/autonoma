import type { CommandSpec } from "../../commands";
import type { ExecutionResult } from "../agent";
import {
    type SubmissionUniquenessGateResult,
    enforceSubmissionUniquenessGate,
    indicatesUnreadableResult,
} from "../verification";

export type LocalExecutionVerdict = "passed" | "failed" | "unverified";

export interface LocalExecutionOutcome {
    passed: boolean;
    exitCode: 0 | 1;
    verdict: LocalExecutionVerdict;
    reason: string;
    uniquenessGate?: SubmissionUniquenessGateResult;
}

function hasPassingAssertStep<TSpec extends CommandSpec>(result: ExecutionResult<TSpec>): boolean {
    const assertSteps = result.generatedSteps.filter(
        (step) => String(step.executionOutput.stepData.interaction) === "assert",
    );
    if (assertSteps.length === 0) return false;

    return assertSteps.every((step) => {
        const rawResults = (step.executionOutput.result as { results?: Array<{ metCondition?: boolean }> } | undefined)
            ?.results;
        if (!Array.isArray(rawResults)) return true;
        return rawResults.length > 0 && rawResults.every((entry) => entry.metCondition === true);
    });
}

function hasFailedAssertionAttempt<TSpec extends CommandSpec>(result: ExecutionResult<TSpec>): boolean {
    const failedAttempts = result.failedAttempts ?? [];
    if (failedAttempts.length === 0) return false;

    // If any assert attempt failed and no subsequent assert succeeded, treat as failed.
    let hasFailedAssert = false;
    for (let i = failedAttempts.length - 1; i >= 0; i -= 1) {
        if (String(failedAttempts[i]!.interaction) === "assert") {
            hasFailedAssert = true;
            break;
        }
    }
    if (!hasFailedAssert) return false;

    return !hasPassingAssertStep(result);
}

/**
 * Evaluates a local execution result into a deterministic pass/fail verdict and process exit code.
 *
 * Rules:
 * - Missing/unreadable result => exitCode 1 ("unverified")
 * - `success !== true` or `finishReason !== "success"` => exitCode 1 ("unverified" if unreadable signal, else "failed")
 * - No passing `assert` step or failed assertion => exitCode 1 ("failed")
 * - Only verified successful executions return exitCode 0 ("passed")
 */
export function evaluateLocalExecutionOutcome<TSpec extends CommandSpec>(
    result: ExecutionResult<TSpec> | null | undefined,
): LocalExecutionOutcome {
    if (result == null) {
        return {
            passed: false,
            exitCode: 1,
            verdict: "unverified",
            reason: "Execution result is missing or unreadable",
        };
    }

    const reasoning = result.reasoning?.trim() || "Execution failed without reasoning";

    if (result.success !== true) {
        const verdict: LocalExecutionVerdict =
            result.unverifiedClaimsBlocked || indicatesUnreadableResult(reasoning) ? "unverified" : "failed";
        return {
            passed: false,
            exitCode: 1,
            verdict,
            reason: reasoning,
        };
    }

    if (result.finishReason !== "success") {
        return {
            passed: false,
            exitCode: 1,
            verdict: "failed",
            reason: `Execution did not finish cleanly (finishReason=${result.finishReason}): ${reasoning}`,
        };
    }

    if (result.generatedSteps.length === 0 || !hasPassingAssertStep(result) || hasFailedAssertionAttempt(result)) {
        return {
            passed: false,
            exitCode: 1,
            verdict: "failed",
            reason: "Execution reported success without a passing assertion",
        };
    }

    const uniquenessGate = enforceSubmissionUniquenessGate(result);
    if (!uniquenessGate.passed) {
        return {
            passed: false,
            exitCode: 1,
            verdict: uniquenessGate.verdict === "unverified" ? "unverified" : "failed",
            reason: uniquenessGate.reason ?? "Primary draft uniqueness gate failed",
            uniquenessGate,
        };
    }

    return {
        passed: true,
        exitCode: 0,
        verdict: "passed",
        reason: reasoning,
        uniquenessGate,
    };
}

/**
 * Resolves the process exit code for local CLI execution.
 * Returns 0 only on verified success; returns 1 for any failure, assertion failure, or unreadable result.
 */
export function resolveLocalExecutionExitCode<TSpec extends CommandSpec>(
    result: ExecutionResult<TSpec> | null | undefined,
): 0 | 1 {
    return evaluateLocalExecutionOutcome(result).exitCode;
}
