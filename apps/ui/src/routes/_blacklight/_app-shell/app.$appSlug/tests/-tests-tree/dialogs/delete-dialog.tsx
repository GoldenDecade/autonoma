import {
  Button,
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@autonoma/blacklight";
import { useDeleteFolder } from "lib/query/folders.queries";
import { useDeleteTest } from "lib/query/tests.queries";
import { useSelectedBranch } from "../../../-use-selected-branch";
import { useAppNavigate } from "../../../../-use-app-navigate";

interface DeleteFolderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  folderId: string;
  folderName: string;
  testCount: number;
  subfolderCount: number;
}

export function DeleteFolderDialog({
  open,
  onOpenChange,
  folderId,
  folderName,
  testCount,
  subfolderCount,
}: DeleteFolderDialogProps) {
  const appNavigate = useAppNavigate();
  const deleteFolder = useDeleteFolder(folderId);

  function handleDelete() {
    deleteFolder.mutate(
      { folderId },
      {
        onSuccess: () => {
          onOpenChange(false);
          void appNavigate({ to: "/app/$appSlug/tests" });
        },
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>删除文件夹 &quot;{folderName}&quot;？</DialogTitle>
          <DialogDescription>
            此操作将删除 {testCount} 个用例和 {subfolderCount} 个子文件夹，且无法撤销。
          </DialogDescription>
        </DialogHeader>
        {deleteFolder.error != null && (
          <p className="px-6 text-sm text-status-critical">{deleteFolder.error.message}</p>
        )}
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>取消</DialogClose>
          <Button variant="destructive" onClick={handleDelete} disabled={deleteFolder.isPending}>
            {deleteFolder.isPending ? "删除中..." : "删除"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface DeleteTestDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  testId: string;
  testName: string;
}

export function DeleteTestDialog({ open, onOpenChange, testId, testName }: DeleteTestDialogProps) {
  const appNavigate = useAppNavigate();
  const branch = useSelectedBranch();
  const deleteTest = useDeleteTest();

  function handleDelete() {
    deleteTest.mutate(
      { testId, branchId: branch.id },
      {
        onSuccess: () => {
          onOpenChange(false);
          void appNavigate({ to: "/app/$appSlug/tests" });
        },
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>删除用例 &quot;{testName}&quot;？</DialogTitle>
          <DialogDescription>
            该用例将停止在 <span className="font-mono">{branch.name}</span> 分支上运行，历史运行记录与问题发现仍会保留。
          </DialogDescription>
        </DialogHeader>
        {deleteTest.error != null && <p className="px-6 text-sm text-status-critical">{deleteTest.error.message}</p>}
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>取消</DialogClose>
          <Button variant="destructive" onClick={handleDelete} disabled={deleteTest.isPending}>
            {deleteTest.isPending ? "删除中..." : "删除"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
