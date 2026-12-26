export type SubmissionVerificationStatus = "passed" | "failed" | "unverified";

export type DuplicateVerificationStatus =
    | "confirmed_unique"
    | "duplicate_detected"
    | "missing_primary"
    | "unverified";

export interface ObservedDraftRecord {
    id: string;
    title?: string;
    /**
     * Draft role:
     * - "primary": main article / submission counted toward uniqueness (default)
     * - "companion": secondary channel artifact (e.g. XHS card pack) counted separately
     */
    kind?: "primary" | "companion";
    channel?: string;
}

export interface PrimarySubmissionVerificationInput {
    /** Whether the final state / backend list was readable and verifiable. */
    readable: boolean;
    /** Error message when the final state could not be read. */
    readError?: string;
    /** Expected number of primary drafts for this submission (defaults to 1). */
    expectedPrimaryCount?: number;
    /** Observed draft records from UI/backend verification. */
    drafts?: ObservedDraftRecord[];
    /** Direct observed primary draft count when individual records are unavailable. */
    observedPrimaryCount?: number;
    /** Asset IDs actually included in the submitted payload (for hidden stale image checks). */
    submittedAssetIds?: string[];
    /** Asset IDs currently visible under the active filter when the user submitted. */
    visibleAssetIds?: string[];
}

export interface PrimarySubmissionVerificationResult {
    status: SubmissionVerificationStatus;
    passed: boolean;
    duplicateStatus: DuplicateVerificationStatus;
    expectedPrimaryCount: number;
    observedPrimaryCount: number | null;
    primaryDraftIds: string[];
    companionCount: number;
    hiddenAssetLeakIds: string[];
    reasons: string[];
    summary: string;
    exitCode: 0 | 1;
}

const UNVERIFIED_NO_DUPLICATE_PATTERNS: RegExp[] = [
    /(?:没有|未|并未|不存在|无)\s*(?:发现|产生|出现|造成|生成|导致)?\s*(?:重复|多次|双份)\s*(?:提交|送审|起稿|出稿|稿件|待审稿|创建)/i,
    /没有重复/i,
    /无重复提交/i,
    /\bno\s+duplicate(?:\s+(?:submission|submissions|draft|drafts|item|items|record|records|entry|entries))?\b/i,
    /\bno\s+duplicates?\s+(?:were\s+)?(?:created|submitted|found|generated)\b/i,
    /\bdid\s+not\s+(?:create|produce|submit)\s+(?:any\s+)?duplicates?\b/i,
    /\bnot\s+duplicated\b/i,
];

const UNREADABLE_SIGNAL_PATTERNS: RegExp[] = [
    /结果不可读/i,
    /无法读取/i,
    /未确认/i,
    /不可读/i,
    /\bunreadable\b/i,
    /\bcannot\s+read\b/i,
    /\bunable\s+to\s+(?:read|verify|confirm)\b/i,
    /\bunverified\b/i,
    /\b500\b|\b502\b|\b503\b|\b504\b/,
];

/**
 * Returns true if the text makes an unverified claim that no duplicate submission occurred.
 */
export function hasUnverifiedNoDuplicateClaim(text: string | undefined): boolean {
    if (!text) return false;
    return UNVERIFIED_NO_DUPLICATE_PATTERNS.some((pattern) => pattern.test(text));
}

/**
 * Returns true if the text indicates the final result could not be read or verified.
 */
export function indicatesUnreadableResult(text: string | undefined): boolean {
    if (!text) return false;
    return UNREADABLE_SIGNAL_PATTERNS.some((pattern) => pattern.test(text));
}

/**
 * Guards against models claiming "no duplicate submission" when execution failed or
 * the final result was unreadable/unverified.
 */
export function sanitizeUnverifiedReasoning(
    reasoning: string | undefined,
    options: { success: boolean; readable?: boolean },
): { reasoning: string; blocked: boolean } {
    const raw = (reasoning ?? "").trim();
    const isUnverifiedContext = !options.success || options.readable === false || indicatesUnreadableResult(raw);

    if (!isUnverifiedContext) {
        return { reasoning: raw, blocked: false };
    }

    if (!hasUnverifiedNoDuplicateClaim(raw)) {
        if (options.readable === false && !raw) {
            return {
                reasoning: "未确认/失败：结果不可读，无法确认是否存在重复提交。",
                blocked: false,
            };
        }
        return { reasoning: raw, blocked: false };
    }

    return {
        reasoning:
            "未确认/失败：结果不可读或校验未通过，无法确认是否存在重复提交（已拦截无核对证据的「无重复提交」声明）。",
        blocked: true,
    };
}

/**
 * Deterministically verifies primary draft count, uniqueness, readability,
 * and hidden stale asset leakage for a submission.
 */
export function verifyPrimarySubmission(
    input: PrimarySubmissionVerificationInput,
): PrimarySubmissionVerificationResult {
    const expectedPrimaryCount = input.expectedPrimaryCount ?? 1;
    const reasons: string[] = [];

    const visibleSet = input.visibleAssetIds != null ? new Set(input.visibleAssetIds) : null;
    const hiddenAssetLeakIds =
        visibleSet != null && input.submittedAssetIds != null
            ? input.submittedAssetIds.filter((id) => !visibleSet.has(id))
            : [];

    if (!input.readable) {
        const errorDetail = input.readError ? `（${input.readError}）` : "";
        reasons.push(`结果不可读${errorDetail}，无法确认主稿数量与是否存在重复提交，强制判为未确认/失败`);
        if (hiddenAssetLeakIds.length > 0) {
            reasons.push(`检测到隐藏旧图随提交泄漏：${hiddenAssetLeakIds.join(", ")}`);
        }
        return {
            status: "unverified",
            passed: false,
            duplicateStatus: "unverified",
            expectedPrimaryCount,
            observedPrimaryCount: null,
            primaryDraftIds: [],
            companionCount: 0,
            hiddenAssetLeakIds,
            reasons,
            summary: reasons.join("；"),
            exitCode: 1,
        };
    }

    const drafts = input.drafts ?? [];
    const primaryDrafts = drafts.filter((draft) => (draft.kind ?? "primary") === "primary");
    const companionCount = drafts.filter((draft) => draft.kind === "companion").length;
    const primaryDraftIds = primaryDrafts.map((draft) => draft.id);
    const observedPrimaryCount =
        input.observedPrimaryCount != null ? input.observedPrimaryCount : primaryDrafts.length;

    let duplicateStatus: DuplicateVerificationStatus = "confirmed_unique";

    if (observedPrimaryCount === 0) {
        duplicateStatus = "missing_primary";
        reasons.push(`未找到待审主稿：期望 ${expectedPrimaryCount} 份，实际 ${observedPrimaryCount} 份`);
    } else if (observedPrimaryCount > expectedPrimaryCount) {
        duplicateStatus = "duplicate_detected";
        const idsText = primaryDraftIds.length > 0 ? ` [${primaryDraftIds.join(", ")}]` : "";
        reasons.push(
            `检测到重复送审：期望主稿 ${expectedPrimaryCount} 份，实际 ${observedPrimaryCount} 份${idsText}`,
        );
    } else if (observedPrimaryCount < expectedPrimaryCount) {
        duplicateStatus = "missing_primary";
        reasons.push(`主稿数量不足：期望 ${expectedPrimaryCount} 份，实际 ${observedPrimaryCount} 份`);
    }

    if (primaryDraftIds.length > 1 && new Set(primaryDraftIds).size !== primaryDraftIds.length) {
        duplicateStatus = "duplicate_detected";
        reasons.push(`主稿列表中存在重复记录 ID：${primaryDraftIds.join(", ")}`);
    }

    if (hiddenAssetLeakIds.length > 0) {
        reasons.push(`检测到筛选切换后仍携带隐藏旧图提交：${hiddenAssetLeakIds.join(", ")}`);
    }

    const passed = reasons.length === 0;
    const status: SubmissionVerificationStatus = passed ? "passed" : "failed";
    const summary = passed
        ? `校验通过：主稿数量唯一（${observedPrimaryCount}/${expectedPrimaryCount}），无重复送审，无隐藏旧图泄漏`
        : reasons.join("；");

    return {
        status,
        passed,
        duplicateStatus,
        expectedPrimaryCount,
        observedPrimaryCount,
        primaryDraftIds,
        companionCount,
        hiddenAssetLeakIds,
        reasons,
        summary,
        exitCode: passed ? 0 : 1,
    };
}

export interface SubmissionUniquenessGateResult {
    triggered: boolean;
    passed: boolean;
    verdict: SubmissionVerificationStatus;
    duplicateStatus: DuplicateVerificationStatus | "not_applicable";
    reason?: string;
    submissionVerification?: PrimarySubmissionVerificationResult;
}

export interface SubmissionGateCandidateResult {
    instruction?: string;
    success: boolean;
    reasoning?: string;
    memory?: Record<string, string>;
    submissionVerification?: PrimarySubmissionVerificationResult;
    generatedSteps: Array<{
        executionOutput: {
            stepData: {
                interaction: unknown;
                params?: unknown;
            };
            result?: unknown;
        };
    }>;
    conversation?: unknown[];
}

const SUBMISSION_INTENT_PATTERNS: RegExp[] = [
    /送审/,
    /待审/,
    /审稿/,
    /起稿/,
    /出稿/,
    /主稿/,
    /提交.*稿/,
    /稿件.*提交/,
    /\bsubmit\b.{0,30}\b(?:draft|manuscript|editorial|review)\b/i,
    /\breview\s+queue\b/i,
    /\bpending\s+(?:draft|review|submission)\b/i,
    /\bprimary\s+draft\b/i,
];

const EXPLICIT_UNIQUENESS_ASSERTION_PATTERNS: RegExp[] = [
    /(?:仅|只|恰好|正好|唯独)\s*(?:有|存在|显示|保留|生成|创建)?\s*(?:1|一)\s*(?:份|条|个|篇)/,
    /主稿(?:数量)?(?:为|等于|是|=|===)\s*1\b/,
    /待审(?:主稿|稿件)?(?:数量)?(?:为|等于|是|=|===)\s*1\b/,
    /唯一(?:一份|主稿|待审|提交)/,
    /(?:无|没有|不存在|未出现|杜绝|不产生)\s*重复(?:送审|提交|起稿|主稿|稿件|待审)/,
    /\b(?:exactly|only)\s+(?:1|one)\s+(?:primary\s+)?(?:draft|submission|item|record|entry)\b/i,
    /\bsingle\s+(?:primary\s+)?(?:draft|submission)\b/i,
    /\bno\s+duplicate(?:\s+(?:primary\s+)?(?:draft|drafts|submission|submissions|item|items|record|records))?\b/i,
    /\b(?:count|total)\s*(?:is|equals|=|===)\s*1\b/i,
    /\bunique\s+(?:primary\s+)?(?:draft|submission)\b/i,
];

const POSITIVE_DUPLICATE_EVIDENCE_PATTERNS: RegExp[] = [
    /(?:出现|存在|显示|看到|有|生成|创建|产生|共计?|实际)\s*(?:[2-9]|\d{2,}|两|二|三)\s*(?:份|条|个|篇)\s*(?:相同|重复|同名)?\s*(?:待审|主稿|稿件|提交|记录)/,
    /(?:两份|2\s*份|二份)\s*(?:待审|主稿|稿件|提交)/,
    /(?:重复送审|重复提交|双稿|重复待审稿)/,
    /\b(?:[2-9]|\d{2,}|two|three)\s+(?:pending\s+)?(?:primary\s+)?(?:drafts|submissions|review\s+items)\b/i,
    /\bduplicate\s+(?:primary\s+)?(?:drafts?|submissions?)\s+(?:detected|found|created|visible)\b/i,
];

const NEGATED_DUPLICATE_CONTEXT_PATTERNS: RegExp[] = [
    /(?:无|没有|未|并未|不存在|杜绝|不产生|防止|防)\s*(?:重复送审|重复提交|双稿|重复待审稿)/,
    /\bno\s+duplicate/i,
    /\bnot\s+duplicate/i,
    /\bwithout\s+duplicate/i,
];

function extractAssertTexts(result: SubmissionGateCandidateResult): {
    assertions: string[];
    reasons: string[];
    allPassingTexts: string[];
} {
    const assertions: string[] = [];
    const reasons: string[] = [];
    const allPassingTexts: string[] = [];

    for (const step of result.generatedSteps) {
        if (String(step.executionOutput.stepData.interaction) !== "assert") continue;
        const params = step.executionOutput.stepData.params as { instruction?: string } | undefined;
        const res = step.executionOutput.result as
            | {
                  outcome?: string;
                  results?: Array<{ assertion?: string; metCondition?: boolean; reason?: string }>;
              }
            | undefined;

        if (Array.isArray(res?.results) && res.results.length > 0) {
            for (const item of res.results) {
                if (item.assertion) assertions.push(item.assertion);
                if (item.reason) reasons.push(item.reason);
                if (item.metCondition === true) {
                    if (item.assertion) allPassingTexts.push(item.assertion);
                    if (item.reason) allPassingTexts.push(item.reason);
                }
            }
        } else if (params?.instruction) {
            assertions.push(params.instruction);
            allPassingTexts.push(params.instruction);
        }
    }

    return { assertions, reasons, allPassingTexts };
}

function hasPositiveDuplicateEvidence(texts: string[]): boolean {
    for (const text of texts) {
        if (!text) continue;
        for (const pattern of POSITIVE_DUPLICATE_EVIDENCE_PATTERNS) {
            const match = pattern.exec(text);
            if (!match) continue;
            const windowStart = Math.max(0, match.index - 8);
            const windowEnd = Math.min(text.length, match.index + match[0].length + 12);
            const snippet = text.slice(windowStart, windowEnd);
            if (NEGATED_DUPLICATE_CONTEXT_PATTERNS.some((neg) => neg.test(snippet))) {
                continue;
            }
            return true;
        }
    }
    return false;
}

function isSubmissionFlow(result: SubmissionGateCandidateResult, extraInstruction?: string): boolean {
    const texts: string[] = [];
    if (extraInstruction) texts.push(extraInstruction);
    if (result.instruction) texts.push(result.instruction);
    if (result.reasoning) texts.push(result.reasoning);
    for (const step of result.generatedSteps) {
        const params = step.executionOutput.stepData.params;
        if (params != null) texts.push(JSON.stringify(params));
    }
    return texts.some((t) => SUBMISSION_INTENT_PATTERNS.some((p) => p.test(t)));
}

/**
 * Mandatory execution/outcome gate that enforces primary draft count & uniqueness verification
 * on submission flows — both during live ExecutionAgent runs and when replaying historical results.
 */
export function enforceSubmissionUniquenessGate(
    result: SubmissionGateCandidateResult,
    options: { instruction?: string } = {},
): SubmissionUniquenessGateResult {
    // 1. Deterministic structured verification always takes precedence when present.
    if (result.submissionVerification != null) {
        const sv = result.submissionVerification;
        if (sv.passed) {
            return {
                triggered: true,
                passed: true,
                verdict: "passed",
                duplicateStatus: sv.duplicateStatus,
                submissionVerification: sv,
            };
        }
        return {
            triggered: true,
            passed: false,
            verdict: sv.status === "unverified" ? "unverified" : "failed",
            duplicateStatus: sv.duplicateStatus,
            reason: sv.summary,
            submissionVerification: sv,
        };
    }

    // 2. For non-submission flows without structured verification, do not interfere.
    if (!isSubmissionFlow(result, options.instruction)) {
        return {
            triggered: false,
            passed: true,
            verdict: "passed",
            duplicateStatus: "not_applicable",
        };
    }

    // 3. Submission flow without structured verification: scan evidence and require explicit uniqueness assertion.
    const { assertions, reasons, allPassingTexts } = extractAssertTexts(result);
    const observationTexts: string[] = [
        ...reasons,
        ...(result.reasoning ? [result.reasoning] : []),
        ...Object.values(result.memory ?? {}),
    ];

    if (hasPositiveDuplicateEvidence(observationTexts)) {
        return {
            triggered: true,
            passed: false,
            verdict: "failed",
            duplicateStatus: "duplicate_detected",
            reason: "检测到重复送审证据（存在多份待审主稿），主稿数量唯一性门禁强制判失败",
        };
    }

    const hasExplicitUniquenessAssertion =
        assertions.some((a) => EXPLICIT_UNIQUENESS_ASSERTION_PATTERNS.some((p) => p.test(a))) ||
        allPassingTexts.some((t) => EXPLICIT_UNIQUENESS_ASSERTION_PATTERNS.some((p) => p.test(t)));

    if (!hasExplicitUniquenessAssertion) {
        return {
            triggered: true,
            passed: false,
            verdict: "failed",
            duplicateStatus: "unverified",
            reason: "送审类用例缺少强制主稿数量与唯一性核对证据（未提供结构化主稿计数且无显式唯一性断言），拒绝放行以防漏报重复送审",
        };
    }

    return {
        triggered: true,
        passed: true,
        verdict: "passed",
        duplicateStatus: "confirmed_unique",
    };
}
