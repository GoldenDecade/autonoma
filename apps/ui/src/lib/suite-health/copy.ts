import type { SuiteHealth, SuiteHealthDriver, SuiteHealthLevel } from "@autonoma/types";
import { WAITING_FOR_FIRST_PULL_REQUEST } from "lib/zero-state/copy";

/**
 * The paragraph for a suite that has never run, which every level's own `body` gets wrong by describing a
 * process that has not begun. Read through `suiteHealthBody` rather than directly.
 */
const NEVER_RUN_BODY =
    "这些测试用例由智能体阅读代码生成，尚未实际操作过你的应用，因此暂时无法验证结果。首次拉取请求会启动真实校验。";

interface SuiteHealthPresentation {
    label: string;
    /** The tooltip's paragraph. Read it through `suiteHealthBody`, which handles the never-run case. */
    body: string;
    /** Tailwind classes for the lit bars, the pill and the header dot at this level. */
    bar: string;
    pill: string;
    dot: string;
}

export const SUITE_HEALTH_PRESENTATION: Record<SuiteHealthLevel, SuiteHealthPresentation> = {
    degraded: {
        label: "已降级",
        body: "运行持续失败且一直无人分诊，智能体已无法区分真实缺陷与过期用例。清理当前未解决的失败项即可恢复。",
        bar: "bg-status-critical",
        pill: "border-status-critical/50 bg-status-critical/10 text-status-critical",
        dot: "bg-status-critical",
    },
    at_risk: {
        label: "有风险",
        body: "部分测试用例间歇性失败。每清理一次失败（无论是应用、预览环境还是测试数据），都能帮助智能体判断哪些用例需要保留，通常处理几项即可回升。",
        bar: "bg-status-high",
        pill: "border-status-high/50 bg-status-high/10 text-status-high",
        dot: "bg-status-high",
    },
    calibrating: {
        label: "校准中",
        body: "用例集刚建立，尚未经过充分验证。每个应用都从这里起步：智能体完成首轮生成后，需要借助真实的拉取请求识别关键用例，并自动修复发生偏移的用例。",
        bar: "bg-status-warn",
        pill: "border-status-warn/50 bg-status-warn/10 text-status-warn",
        dot: "bg-status-warn",
    },
    steady: {
        label: "稳定",
        body: "用例集已历经多次合并验证，智能体可自动修复选择器偏移，无需人工介入。此时出现的失败更可能是真实缺陷。",
        bar: "bg-primary-ink",
        pill: "border-primary-ink/50 bg-primary-ink/10 text-primary-ink",
        dot: "bg-primary-ink",
    },
    proven: {
        label: "可靠",
        body: "已经过数周的持续通过与拉取请求合并验证。在这一等级下，测试失败通常应视为代码缺陷而非用例问题。",
        bar: "bg-status-success",
        pill: "border-status-success/50 bg-status-success/10 text-status-success",
        dot: "bg-status-success",
    },
};

export const SUITE_HEALTH_RAISES = [
    "智能体校验拉取请求时测试用例通过",
    "智能体在拉取请求内完成用例自愈",
    "被标记的缺陷在合并前得到修复",
];

export const SUITE_HEALTH_LOWERS = [
    "失败项连续多日未处理",
    "波动失败次数多于通过次数的用例",
    "预览环境或测试数据持续失败",
];

/**
 * The one thing costing this suite the most. Two suites at the same level routinely need opposite things done, so
 * the level alone is not actionable: one should keep shipping pull requests until its tests converge, the other
 * should go fix its preview environment.
 */
const DRIVER_NOTES: Record<SuiteHealthDriver, string | undefined> = {
    environment: "大部分失败源自预览环境而非测试用例，修复预览环境是提升健康度最快的方式。",
    scenario: "大部分失败源自测试数据而非应用本身，修复测试场景脚本是提升健康度最快的方式。",
    plan: "环境与测试数据均正常，剩余问题是用例尚未贴合应用现状，更多拉取请求会让它们逐步收敛。",
    engine: "大部分失败源自我们的测试执行引擎，而非你的应用，这部分由我们来排查。",
    balanced: "没有单一主导原因，预览环境、测试数据与测试计划的影响大致相当。",
    none: undefined,
};

export function suiteHealthDriverNote(driver: SuiteHealthDriver): string | undefined {
    return DRIVER_NOTES[driver];
}

/**
 * The tooltip's paragraph.
 *
 * `calibrating` has two readings and only one is true at a time: a suite that has run is converging, and a suite
 * that has never run has not started converging. Its stored `body` describes the first in the present tense
 * ("now needs real pull requests to learn which ones matter"), so a brand-new application was being told about
 * a process that had not begun. Keyed off `hasEverRun`, which is what `suiteHealthFooter` below already does.
 */
export function suiteHealthBody(health: SuiteHealth): string {
    if (!health.hasEverRun) return NEVER_RUN_BODY;
    return SUITE_HEALTH_PRESENTATION[health.level].body;
}

/** The tooltip's footer: one concrete number from this app, never a generic promise where a fact will do. */
export function suiteHealthFooter(health: SuiteHealth): string {
    const { evidence, staleIssues, trust, level } = health;

    if (!health.hasEverRun) return WAITING_FOR_FIRST_PULL_REQUEST;

    if (staleIssues > 0 && (level === "degraded" || level === "at_risk")) {
        return `${staleIssues} 项失败等待处理`;
    }

    if (level === "calibrating") return "多数用例集约 2 周进入稳定期";

    if (level === "steady" && evidence.selfHeals > 0) {
        return `近 ${evidence.runs} 次运行中自愈 ${evidence.selfHeals} 个用例`;
    }

    return `近 ${evidence.runs} 次运行中 ${Math.round(trust)}% 已得出结论`;
}

/**
 * The meter's stat line: `21 runs · 3 PRs · 2 heals`. Kept terse rather than spelling out "self-heals" because the
 * sidebar is under 200px wide and the longer word clips.
 */
export function suiteHealthStats(health: SuiteHealth): string {
    const { runs, pullRequests, selfHeals } = health.evidence;
    return `${runs} 次运行 · ${pullRequests} 个 PR · ${selfHeals} 次自愈`;
}
