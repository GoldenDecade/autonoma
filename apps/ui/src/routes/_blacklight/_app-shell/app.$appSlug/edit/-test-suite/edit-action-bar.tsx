import { Button } from "@autonoma/blacklight";
import { useDiscardEdit, useFinalizeEdit } from "lib/query/snapshot-edit.queries";
import { useAppNavigate } from "../../../-use-app-navigate";

export function EditActionBar({ snapshotId }: { snapshotId: string }) {
  const appNavigate = useAppNavigate();

  const finalizeEdit = useFinalizeEdit();
  const discardEdit = useDiscardEdit();

  const navigateBack = () => {
    void appNavigate({ to: "/app/$appSlug/tests" });
  };

  const isActing = finalizeEdit.isPending || discardEdit.isPending;

  return (
    <div className="mt-4 flex items-center justify-between border-t border-border-mid pt-4">
      <Button
        variant="outline"
        size="sm"
        onClick={() => discardEdit.mutate({ snapshotId }, { onSuccess: navigateBack })}
        disabled={isActing}
      >
        {discardEdit.isPending ? "放弃中..." : "放弃修改"}
      </Button>

      <Button
        size="sm"
        onClick={() => finalizeEdit.mutate({ snapshotId }, { onSuccess: navigateBack })}
        disabled={isActing}
      >
        {finalizeEdit.isPending ? "提交中..." : "提交修改"}
      </Button>
    </div>
  );
}
