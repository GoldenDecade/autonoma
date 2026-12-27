import { Badge, Button } from "@autonoma/blacklight";
import { LightningIcon } from "@phosphor-icons/react/Lightning";
import { PencilSimpleIcon } from "@phosphor-icons/react/PencilSimple";
import { TrashIcon } from "@phosphor-icons/react/Trash";
import { ReasoningMarkdown } from "components/snapshot/reasoning-block";
import { useRemoveTestFromEdit, useStartRuns } from "lib/query/snapshot-edit.queries";
import type { RouterOutputs } from "lib/trpc";
import { useState } from "react";
import { EditTestDialog } from "./edit-test-dialog";

type EditSession = RouterOutputs["snapshotEdit"]["get"];
type TestCaseEntry = EditSession["testSuite"]["testCases"][number];
type RunEntry = EditSession["runs"][number];

interface EditTestDetailProps {
  snapshotId: string;
  testCase: TestCaseEntry;
  /** This test's most recent run on the snapshot, if it has been run at all. */
  run?: RunEntry;
}

export function EditTestDetail({ snapshotId, testCase, run }: EditTestDetailProps) {
  const removeTest = useRemoveTestFromEdit();
  const startRuns = useStartRuns();
  const [showEditDialog, setShowEditDialog] = useState(false);

  const isRunning = run != null && (run.status === "pending" || run.status === "queued" || run.status === "running");

  return (
    <div className="flex h-full flex-col overflow-y-auto p-6">
      <div className="mb-6">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-medium tracking-tight text-text-primary">{testCase.name}</h2>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {run != null && <GenerationBadge status={run.status} />}
            {!isRunning && (
              <Button
                variant="outline"
                size="xs"
                onClick={() => startRuns.mutate({ snapshotId, testCaseIds: [testCase.id] })}
                disabled={startRuns.isPending}
              >
                <LightningIcon size={14} />
                生成
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon-xs"
              className="text-text-secondary hover:text-text-primary"
              aria-label="编辑用例"
              onClick={() => setShowEditDialog(true)}
            >
              <PencilSimpleIcon size={14} />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              className="text-text-secondary hover:text-status-critical"
              aria-label="删除用例"
              onClick={() => removeTest.mutate({ snapshotId, testCaseId: testCase.id })}
              disabled={removeTest.isPending}
            >
              <TrashIcon size={14} />
            </Button>
          </div>
        </div>
      </div>

      <EditTestDialog
        snapshotId={snapshotId}
        testCaseId={testCase.id}
        currentPlan={testCase.plan?.prompt ?? ""}
        currentScenarioId={testCase.plan?.scenarioId ?? undefined}
        open={showEditDialog}
        onOpenChange={setShowEditDialog}
      />

      <div className="min-h-0 flex-1 overflow-y-auto">
        <TestPlanView plan={testCase.plan} />
      </div>
    </div>
  );
}

// ─── Empty State ─────────────────────────────────────────────────────────────

export function EditTestDetailEmpty() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 text-text-secondary">
      <p className="text-sm">请选择一个用例查看详情</p>
    </div>
  );
}

// ─── Generation Badge ────────────────────────────────────────────────────────

function generationBadgeVariant(
  status: string,
): "status-passed" | "status-failed" | "status-running" | "status-pending" | "outline" {
  switch (status) {
    case "success":
      return "status-passed";
    case "failed":
      return "status-failed";
    case "running":
      return "status-running";
    case "pending":
    case "queued":
      return "status-pending";
    default:
      return "outline";
  }
}

function generationStatusLabel(status: string): string {
  switch (status) {
    case "success":
      return "通过";
    case "failed":
      return "失败";
    case "running":
      return "运行中";
    case "queued":
      return "排队中";
    case "pending":
      return "等待中";
    default:
      return status;
  }
}

function GenerationBadge({ status }: { status: string }) {
  return <Badge variant={generationBadgeVariant(status)}>{generationStatusLabel(status)}</Badge>;
}

// ─── Plan Tab ────────────────────────────────────────────────────────────────

export function TestPlanView({ plan }: { plan: { prompt: string } | null }) {
  if (plan == null) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-12 text-text-secondary">
        <p className="text-sm">未定义测试计划</p>
      </div>
    );
  }

  return (
    <div className="border border-border-mid bg-surface-base p-4">
      <ReasoningMarkdown content={plan.prompt} />
    </div>
  );
}
