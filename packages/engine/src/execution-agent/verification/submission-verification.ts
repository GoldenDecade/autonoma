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
