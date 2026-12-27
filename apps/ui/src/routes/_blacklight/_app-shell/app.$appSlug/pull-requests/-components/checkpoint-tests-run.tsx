import { Badge, cn } from "@autonoma/blacklight";
import type { CheckpointPresentationSummary } from "@autonoma/types";
import { formatRelativeTime } from "lib/format";
import type { RouterOutputs } from "lib/trpc";
import { ExecutedTestLink } from "./executed-test-link";
import { unresolvedLabel } from "./outcome-vocab";

type ExecutedTest = RouterOutputs["branches"]["snapshotDetail"]["executedTests"][number];
type RunStatus = ExecutedTest["status"];
type FinalOutcome = ExecutedTest["finalOutcome"];
type StatusBadgeVariant = "status-pending" | "status-running" | "status-passed" | "status-failed";

interface CheckpointTestsRunProps {
  executedTests: ExecutedTest[];
  totalTests: number;
  // Drives the unresolved-bucket wording ("running" vs "awaiting review") so the
  // breakdown header agrees with the checkpoint rail row for the same snapshot.
  executionState?: CheckpointPresentationSummary["executionState"];
  maxRows?: number;
  className?: string;
}

export function CheckpointTestsRun({
  executedTests,
  totalTests,
  executionState,
  maxRows,
  className,
}: CheckpointTestsRunProps) {
  if (executedTests.length === 0) {
    return (
      <div className={cn("border border-border-dim bg-surface-void px-4 py-4 text-sm text-text-secondary", className)}>
        {totalTests > 0 ? "此检查点未运行任何用例" : "此检查点未分配任何用例"}
      </div>
    );
  }

  const orderedTests = TEST_GROUPS.flatMap((group) =>
    executedTests.filter((test) => group.outcomes.includes(test.finalOutcome)),
  );
  const visibleTests = orderedTests.slice(0, maxRows ?? orderedTests.length);
  const hiddenCount = executedTests.length - visibleTests.length;

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      {TEST_GROUPS.map((group) => {
        const tests = visibleTests.filter((test) => group.outcomes.includes(test.finalOutcome));
        if (tests.length === 0) return null;
        return (
          <div key={group.label} className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2 font-mono text-2xs font-semibold uppercase tracking-widest text-text-secondary">
              <span>{group.outcomes.includes("unresolved") ? unresolvedLabel(executionState) : group.label}</span>
              <span>·</span>
              <span>{executedTests.filter((test) => group.outcomes.includes(test.finalOutcome)).length}</span>
            </div>
            <div className="flex flex-col gap-1.5">
              {tests.map((test) => (
                <ExecutedTestRow key={test.testCase.id} test={test} />
              ))}
            </div>
          </div>
        );
      })}

      {hiddenCount > 0 && (
        <div className="border border-border-dim bg-surface-void px-4 py-2 font-mono text-2xs text-text-secondary">
          已显示 {visibleTests.length} / {executedTests.length} 条运行用例
        </div>
      )}
    </div>
  );
}

function ExecutedTestRow({ test }: { test: ExecutedTest }) {
  return (
    <div className="border border-border-dim bg-surface-void px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <ExecutedTestLink test={test} className="min-w-0 flex-1 truncate text-sm font-medium text-text-primary">
          {test.testCase.name}
        </ExecutedTestLink>
        <div className="flex shrink-0 items-center gap-1.5">
          <Badge variant={FINAL_OUTCOME_BADGE[test.finalOutcome]}>{finalOutcomeLabel(test)}</Badge>
        </div>
        <span className="font-mono text-2xs text-text-secondary">{formatRelativeTime(test.latestRunAt)}</span>
      </div>
    </div>
  );
}

const TEST_GROUPS: Array<{ label: string; outcomes: FinalOutcome[] }> = [
  { label: "失败", outcomes: ["failed"] },
  { label: "环境准备失败", outcomes: ["setup_failed"] },
  { label: "运行中", outcomes: ["unresolved"] },
  { label: "已通过", outcomes: ["passed"] },
];

const FINAL_OUTCOME_BADGE: Record<FinalOutcome, StatusBadgeVariant | "warn"> = {
  unresolved: "status-running",
  passed: "status-passed",
  failed: "status-failed",
  setup_failed: "warn",
};

const RUN_STATUS_LABEL: Record<RunStatus, string> = {
  pending: "等待中",
  queued: "排队中",
  running: "运行中",
  success: "通过",
  failed: "失败",
};

function finalOutcomeLabel(test: ExecutedTest): string {
  if (test.finalOutcome === "passed") return "已通过";
  if (test.finalOutcome === "failed") return "失败";
  if (test.finalOutcome === "setup_failed") return "环境准备失败";
  return RUN_STATUS_LABEL[test.status];
}
