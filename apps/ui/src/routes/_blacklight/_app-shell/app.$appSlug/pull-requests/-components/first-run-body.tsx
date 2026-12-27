import { AgentCube, type AgentCubeState, ReviewPipeline, type ReviewPipelineStage } from "@autonoma/blacklight";
import type { PrPipelineStatus } from "@autonoma/types";

const STAGE_BY_KIND = {
  building: "preview",
  pending_checks: "preview",
  analyzing: "run",
} as const satisfies Partial<Record<PrPipelineStatus["kind"], ReviewPipelineStage>>;

export type InFlightPipelineKind = keyof typeof STAGE_BY_KIND;

/** Asked of the rail map itself, so placing a kind on the rail is the only edit adding an in-flight kind takes. */
export function isInFlightPipelineKind(kind: PrPipelineStatus["kind"]): kind is InFlightPipelineKind {
  return Object.hasOwn(STAGE_BY_KIND, kind);
}

const CUBE_BY_KIND: Record<InFlightPipelineKind, AgentCubeState> = {
  building: "processing",
  pending_checks: "processing",
  analyzing: "analyzing",
};

const HEADLINE_BY_KIND: Record<InFlightPipelineKind, string> = {
  building: "正在构建预览环境。",
  pending_checks: "预览环境已就绪，正在等待检查。",
  analyzing: "正在预览环境中运行用例集。",
};

/**
 * No estimate: the analyze phase has no measured percentiles, and `preview-waiting.tsx` sets the rule that a
 * promise the page visibly breaks is worse than no promise. It gets a phase name and nothing more.
 */
export function FirstRunBody({ kind, prNumber }: { kind: InFlightPipelineKind; prNumber: number }) {
  return (
    <div className="flex items-start gap-4 border-b border-border-dim bg-surface-raised/30 px-4 py-4">
      <AgentCube state={CUBE_BY_KIND[kind]} size={34} className="mt-0.5 shrink-0" />

      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-col gap-1">
          <span className="font-mono text-4xs font-semibold uppercase tracking-widest text-primary-ink">
            首次评审 · #{prNumber}
          </span>
          <h3 className="text-base font-semibold text-text-primary">{HEADLINE_BY_KIND[kind]}</h3>
          <p className="text-sm leading-relaxed text-text-secondary">
            评审结论将以评论形式发送至拉取请求，您无需保持此页面打开。
          </p>
        </div>

        <ReviewPipeline activeStage={STAGE_BY_KIND[kind]} />
      </div>
    </div>
  );
}
