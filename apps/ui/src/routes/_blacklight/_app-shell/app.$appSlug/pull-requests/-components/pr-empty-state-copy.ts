import type { PullRequestStateFilter } from "lib/query/branches.queries";

/**
 * The EMPTY readings: this repository has had pull requests and this tab has none right now. The zero reading -
 * nothing has ever happened here - is the vigil body, which names what starts a run rather than reporting a count.
 */
export const PR_EMPTY_DESCRIPTION: Record<PullRequestStateFilter, string> = {
    open: "当拉取请求开启且非草稿时，Autonoma 会自动发起评审。当前没有开启中的拉取请求。",
    merged: "拉取请求合并后会显示在此处，并附带合并时的检查点记录。",
    closed: "未合并即关闭的拉取请求会显示在此处，同时保留智能体的检查结果。",
};
