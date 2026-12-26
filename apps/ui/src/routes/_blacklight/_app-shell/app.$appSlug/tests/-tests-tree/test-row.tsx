import { BrailleSpinner, cn } from "@autonoma/blacklight";
import { FileTextIcon } from "@phosphor-icons/react/FileText";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useAPIMutation } from "lib/query/api-queries";
import { trpc } from "lib/trpc";
import { Play } from "lucide-react";
import { useCurrentApplication } from "../../../-use-current-application";
import { useTestChanges } from "../-use-test-changes";
import { TestActionsMenu } from "./test-actions-menu";
import { useTestsTree } from "./tests-tree-context";
import type { TestCaseRecord } from "./tree-types";

interface TestRowProps {
  node: TestCaseRecord;
  level: number;
}

export function TestRow({ node, level }: TestRowProps) {
  const currentApp = useCurrentApplication();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { selectedTestSlug, selectTest, openRename, openDeleteTest } = useTestsTree();
  const changeStatus = useTestChanges().byTestId.get(node.id);
  const isSelected = selectedTestSlug === node.slug;
  const isNew = changeStatus === "added";
  const isModified = changeStatus === "modified";

  const runTest = useAPIMutation({
    ...trpc.applications.runSuite.mutationOptions({
      onSuccess: (res) => {
        void queryClient.invalidateQueries({
          queryKey: trpc.generations.list.queryKey({ applicationId: currentApp.id }),
        });
        const firstGenerationId = res.generationIds[0];
        if (firstGenerationId != null) {
          void navigate({
            to: "/app/$appSlug/generations/$generationId",
            params: { appSlug: currentApp.slug, generationId: firstGenerationId },
          });
          return;
        }
        void navigate({ to: "/app/$appSlug/runs", params: { appSlug: currentApp.slug } });
      },
    }),
    successToast: { title: "Test run started" },
    errorToast: { title: "Failed to start test run" },
  });

  function handleRun(e: React.MouseEvent<HTMLButtonElement>) {
    e.stopPropagation();
    runTest.mutate({ applicationId: currentApp.id, testCaseIds: [node.id] });
  }

  return (
    <div
      data-test-slug={node.slug}
      className={cn(
        "group flex w-full items-center gap-1.5 py-1.5 pr-2 text-left text-sm transition-colors hover:bg-surface-base",
        isSelected && "bg-surface-base",
      )}
      style={{ paddingLeft: `${level * 16 + 12}px` }}
    >
      <button onClick={() => selectTest(node.slug)} type="button" className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
        <span className="w-4 shrink-0" />
        <FileTextIcon size={14} className={cn("shrink-0", isNew ? "text-primary-ink" : "text-text-secondary")} />
        <span
          className={cn(
            "truncate",
            isNew ? "text-primary-ink" : isSelected ? "font-medium text-text-primary" : "text-text-secondary",
          )}
        >
          {node.name}
        </span>
        {isModified && (
          <span
            className="size-1.5 shrink-0 bg-primary"
            aria-label="Modified on this branch"
            title="Modified on this branch"
          />
        )}
      </button>
      <button
        type="button"
        onClick={handleRun}
        disabled={runTest.isPending}
        aria-label={`Run ${node.name}`}
        title={`Run ${node.name}`}
        className="shrink-0 rounded p-0.5 text-text-secondary opacity-0 transition-opacity hover:bg-surface-raised hover:text-primary-ink focus-visible:opacity-100 group-hover:opacity-100 disabled:opacity-100"
      >
        {runTest.isPending ? <BrailleSpinner animation="braille" size="sm" /> : <Play className="size-3.5" />}
      </button>
      <TestActionsMenu
        onRename={() => openRename("test", node.id, node.name)}
        onDelete={() => openDeleteTest(node.id, node.name)}
      />
    </div>
  );
}
