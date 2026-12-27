import { Badge, Button } from "@autonoma/blacklight";
import { XIcon } from "@phosphor-icons/react/X";
import { CHANGE_BADGE_VARIANTS } from "components/snapshot/change-badge-variants";
import { useDiscardChange, useEditSession } from "lib/query/snapshot-edit.queries";
import type { RouterOutputs } from "lib/trpc";
import { EditTab } from "../-edit-tab-content";

type EditSession = RouterOutputs["snapshotEdit"]["get"];
type SnapshotChange = EditSession["changes"][number];

const CHANGE_TYPE_LABELS: Record<SnapshotChange["type"], string> = {
  added: "新增",
  removed: "删除",
  updated: "更新",
};

export function EditChangesTab({ snapshotId }: { snapshotId: string }) {
  const { data: session } = useEditSession(snapshotId);
  const changes = session.changes;
  if (changes.length === 0) {
    return (
      <EditTab className="flex justify-center items-center w-full">
        <div className="flex flex-col items-center justify-center gap-2 py-16 text-text-secondary">
          <p className="text-sm">暂无变更</p>
          <p className="text-2xs">添加、删除或更新测试用例后，变更会显示在此处。</p>
        </div>
      </EditTab>
    );
  }

  return (
    <EditTab className="flex flex-col justify-start w-full">
      {changes.map((change) => (
        <ChangeRow key={change.testCaseId} snapshotId={snapshotId} change={change} />
      ))}
    </EditTab>
  );
}

function ChangeRow({ snapshotId, change }: { snapshotId: string; change: SnapshotChange }) {
  const discardChange = useDiscardChange();

  return (
    <div className={"flex items-center justify-between px-5 py-4 bg-surface-raised border-1 border-border-dim"}>
      <div className="flex items-center gap-3">
        <Badge variant={CHANGE_BADGE_VARIANTS[change.type]}>{CHANGE_TYPE_LABELS[change.type]}</Badge>
        <span className="font-mono text-sm text-text-primary">{change.testCaseName}</span>
      </div>
      <Button
        variant="ghost"
        size="icon-xs"
        className="text-text-secondary hover:text-status-critical"
        aria-label="撤销变更"
        onClick={() => discardChange.mutate({ snapshotId, testCaseId: change.testCaseId })}
        disabled={discardChange.isPending}
      >
        <XIcon size={14} />
      </Button>
    </div>
  );
}
