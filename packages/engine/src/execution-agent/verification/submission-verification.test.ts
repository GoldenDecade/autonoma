import { describe, expect, it } from "vitest";
import {
    enforceSubmissionUniquenessGate,
    hasUnverifiedNoDuplicateClaim,
    sanitizeUnverifiedReasoning,
    verifyPrimarySubmission,
} from "./submission-verification";

describe("verifyPrimarySubmission", () => {
    it("passes for a unique primary draft even when companion channel artifacts exist", () => {
        const result = verifyPrimarySubmission({
            readable: true,
            expectedPrimaryCount: 1,
            drafts: [
                { id: "draft-1", title: "微境科普主稿", kind: "primary", channel: "wechat" },
                { id: "xhs-1", title: "配套小红书图卡", kind: "companion", channel: "xiaohongshu" },
            ],
            submittedAssetIds: ["img-visible-1"],
            visibleAssetIds: ["img-visible-1", "img-visible-2"],
        });

        expect(result.status).toBe("passed");
        expect(result.passed).toBe(true);
        expect(result.duplicateStatus).toBe("confirmed_unique");
        expect(result.observedPrimaryCount).toBe(1);
        expect(result.companionCount).toBe(1);
        expect(result.hiddenAssetLeakIds).toEqual([]);
        expect(result.exitCode).toBe(0);
    });

    it("fails and flags duplicate_detected when retry creates two primary drafts", () => {
        const result = verifyPrimarySubmission({
            readable: true,
            expectedPrimaryCount: 1,
            drafts: [
                { id: "draft-1", title: "微境科普主稿", kind: "primary" },
                { id: "draft-2", title: "微境科普主稿", kind: "primary" },
            ],
        });

        expect(result.status).toBe("failed");
        expect(result.passed).toBe(false);
        expect(result.duplicateStatus).toBe("duplicate_detected");
        expect(result.observedPrimaryCount).toBe(2);
        expect(result.exitCode).toBe(1);
        expect(result.summary).toContain("重复送审");
    });

    it("marks unreadable result as unverified/failed and never claims no duplicate submission", () => {
        const result = verifyPrimarySubmission({
            readable: false,
            readError: "HTTP 500 review queue unavailable",
            expectedPrimaryCount: 1,
        });

        expect(result.status).toBe("unverified");
        expect(result.passed).toBe(false);
        expect(result.duplicateStatus).toBe("unverified");
        expect(result.observedPrimaryCount).toBeNull();
        expect(result.exitCode).toBe(1);
        expect(hasUnverifiedNoDuplicateClaim(result.summary)).toBe(false);
    });

    it("fails when hidden stale assets from a previous filter leak into submission payload", () => {
        const result = verifyPrimarySubmission({
            readable: true,
            expectedPrimaryCount: 1,
            drafts: [{ id: "draft-1", title: "筛选后送审稿", kind: "primary" }],
            submittedAssetIds: ["img-cat-a-hidden", "img-cat-b-visible"],
            visibleAssetIds: ["img-cat-b-visible"],
        });

        expect(result.status).toBe("failed");
        expect(result.passed).toBe(false);
        expect(result.hiddenAssetLeakIds).toEqual(["img-cat-a-hidden"]);
        expect(result.exitCode).toBe(1);
    });
});

describe("sanitizeUnverifiedReasoning", () => {
    it("blocks Chinese and English unverified no-duplicate claims on failed/unreadable runs", () => {
        const zh = sanitizeUnverifiedReasoning("列表接口报错 500 无法读取，但没有重复提交。", {
            success: false,
            readable: false,
        });
        expect(zh.blocked).toBe(true);
        expect(zh.reasoning).toContain("未确认/失败");

        const en = sanitizeUnverifiedReasoning("Queue page failed to load, but no duplicate submission occurred.", {
            success: false,
            readable: false,
        });
        expect(en.blocked).toBe(true);
        expect(en.reasoning).toContain("未确认/失败");
    });

    it("preserves verified passing reasoning untouched", () => {
        const ok = sanitizeUnverifiedReasoning("Verified exactly 1 primary draft with no duplicate submission.", {
            success: true,
            readable: true,
        });
        expect(ok.blocked).toBe(false);
        expect(ok.reasoning).toContain("Verified exactly 1 primary draft");
    });
});

describe("enforceSubmissionUniquenessGate intent matching", () => {
    it("does not trigger on generic Submit button instructions such as login forms", () => {
        const gate = enforceSubmissionUniquenessGate({
            instruction: "Click the Submit button to log in",
            success: true,
            reasoning: "Logged into the dashboard successfully.",
            generatedSteps: [],
        });

        expect(gate.triggered).toBe(false);
        expect(gate.passed).toBe(true);
        expect(gate.duplicateStatus).toBe("not_applicable");
    });

    it("triggers on English and Chinese draft or editorial review submission flows", () => {
        const english = enforceSubmissionUniquenessGate({
            instruction: "Submit the draft for editorial review",
            success: true,
            reasoning: "Submitted once.",
            generatedSteps: [],
        });
        expect(english.triggered).toBe(true);
        expect(english.passed).toBe(false);
        expect(english.duplicateStatus).toBe("unverified");

        const chinese = enforceSubmissionUniquenessGate({
            instruction: "将这篇稿件送审一次并确认结果",
            success: true,
            reasoning: "已送审。",
            generatedSteps: [],
        });
        expect(chinese.triggered).toBe(true);
        expect(chinese.passed).toBe(false);
        expect(chinese.duplicateStatus).toBe("unverified");
    });
});
