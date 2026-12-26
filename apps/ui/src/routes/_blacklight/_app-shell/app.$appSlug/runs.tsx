import {
  Badge,
  BrailleSpinner,
  Button,
  type ColumnDef,
  Input,
  MetricCard,
  MetricLabel,
  MetricValue,
  Panel,
  PanelBody,
  PanelHeader,
  PanelTitle,
  Skeleton,
  SortableTable,
  TableSkeleton,
  cn,
} from "@autonoma/blacklight";
import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { formatDate, formatRelativeTime } from "lib/format";
import { toGenerationBadgeVariant, toGenerationStatusLabel } from "lib/generation-status";
import { useAPIMutation } from "lib/query/api-queries";
import { ensureGenerationsListData, useGenerations } from "lib/query/generations.queries";
import { trpc } from "lib/trpc";
import { Activity, CheckCircle2, ChevronRight, Clock, FlaskConical, Play, Search, XCircle } from "lucide-react";
import { useState } from "react";
import { AppLink } from "../-app-link";
import { useCurrentApplication } from "../-use-current-application";

type StatusFilter = "all" | "passed" | "failed" | "running";

type GenerationItem = ReturnType<typeof useGenerations>["data"][number];

const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "passed", label: "Passed" },
  { value: "failed", label: "Failed" },
  { value: "running", label: "Running" },
];

const ACTIVE_STATUSES: ReadonlySet<GenerationItem["status"]> = new Set(["queued", "pending", "running"]);

function isActiveStatus(status: GenerationItem["status"]): boolean {
  return ACTIVE_STATUSES.has(status);
}

function matchesStatusFilter(status: GenerationItem["status"], filter: StatusFilter): boolean {
  switch (filter) {
    case "all":
      return true;
    case "passed":
      return status === "success";
    case "failed":
      return status === "failed";
    case "running":
      return isActiveStatus(status);
  }
}

function formatDuration(durationMs: number | undefined): string {
  if (durationMs == null || durationMs < 0) return "-";
  const totalSeconds = Math.round(durationMs / 1000);
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}m ${seconds}s`;
}

export const Route = createFileRoute("/_blacklight/_app-shell/app/$appSlug/runs")({
  loader: ({ context, params: { appSlug } }) => {
    const app = context.applications.find((a) => a.slug === appSlug);
    if (app == null) return;
    return ensureGenerationsListData(context.queryClient, app.id);
  },
  component: RunsPage,
  pendingComponent: RunsPageSkeleton,
});

function summarizeRuns(generations: GenerationItem[]) {
  let passed = 0;
  let failed = 0;
  let active = 0;
  let latestCreatedAt: Date | undefined;

  for (const gen of generations) {
    if (gen.status === "success") passed += 1;
    else if (gen.status === "failed") failed += 1;
    else if (isActiveStatus(gen.status)) active += 1;

    if (latestCreatedAt == null || gen.createdAt.getTime() > latestCreatedAt.getTime()) {
      latestCreatedAt = gen.createdAt;
    }
  }

  const completed = passed + failed;
  const passRate = completed > 0 ? Math.round((passed / completed) * 100) : undefined;

  return {
    total: generations.length,
    passed,
    failed,
    active,
    completed,
    passRate,
    latestCreatedAt,
  };
}

function filterCount(summary: ReturnType<typeof summarizeRuns>, filter: StatusFilter): number {
  switch (filter) {
    case "all":
      return summary.total;
    case "passed":
      return summary.passed;
    case "failed":
      return summary.failed;
    case "running":
      return summary.active;
  }
}

function RunsContent() {
  const currentApp = useCurrentApplication();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const { data: generations } = useGenerations();

  const runSuite = useAPIMutation({
    ...trpc.applications.runSuite.mutationOptions({
      onSuccess: () => {
        void queryClient.invalidateQueries({
          queryKey: trpc.generations.list.queryKey({ applicationId: currentApp.id }),
        });
      },
    }),
    successToast: { title: "Suite run started" },
    errorToast: { title: "Failed to start suite run" },
  });

  const summary = summarizeRuns(generations);
  const query = search.trim().toLowerCase();
  const filteredGenerations = generations.filter((gen) => {
    if (!matchesStatusFilter(gen.status, statusFilter)) return false;
    if (query === "") return true;
    return gen.testName.toLowerCase().includes(query) || gen.shortId.toLowerCase().includes(query);
  });

  const columns: ColumnDef<GenerationItem, unknown>[] = [
    {
      id: "name",
      accessorKey: "testName",
      header: "Test",
      size: 400,
      enableSorting: true,
      cell: ({ row }) => (
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-sm font-medium text-text-primary">{row.original.testName}</span>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-2xs text-text-secondary">{row.original.shortId}</span>
            {row.original.tags.map((tag) => (
              <Badge key={tag} variant="outline" className="text-2xs">
                {tag}
              </Badge>
            ))}
          </div>
        </div>
      ),
    },
    {
      id: "status",
      accessorKey: "status",
      header: "Status",
      size: 140,
      enableSorting: true,
      cell: ({ row }) => (
        <Badge variant={toGenerationBadgeVariant(row.original.status)}>
          {toGenerationStatusLabel(row.original.status)}
        </Badge>
      ),
    },
    {
      id: "steps",
      accessorKey: "stepCount",
      header: "Steps",
      size: 90,
      enableSorting: true,
      cell: ({ row }) => (
        <span className="font-mono text-sm tabular-nums text-text-secondary">{row.original.stepCount}</span>
      ),
    },
    {
      id: "durationMs",
      accessorKey: "durationMs",
      header: "Duration",
      size: 100,
      enableSorting: true,
      cell: ({ row }) => (
        <span className="font-mono text-xs tabular-nums text-text-secondary">
          {formatDuration(row.original.durationMs)}
        </span>
      ),
    },
    {
      id: "createdAt",
      accessorKey: "createdAt",
      header: "Created",
      size: 170,
      enableSorting: true,
      cell: ({ row }) => (
        <span className="whitespace-nowrap font-mono text-xs text-text-secondary">
          {formatDate(row.original.createdAt)}
        </span>
      ),
    },
    {
      id: "inspect",
      header: "",
      size: 48,
      enableSorting: false,
      cell: () => <ChevronRight className="ml-auto size-4 text-text-secondary" />,
    },
  ];

  const emptyMessage =
    generations.length === 0
      ? "No runs yet. Trigger Run All or run an individual test from Tests."
      : "No runs match your current filters.";

  return (
    <div className="flex h-full min-h-0 flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-medium tracking-tight text-text-primary">Runs</h1>
            {summary.active > 0 && (
              <Badge variant="status-running" className="gap-1.5 font-mono text-3xs uppercase tracking-wider">
                <span className="size-1.5 animate-pulse rounded-full bg-current" />
                Live polling
              </Badge>
            )}
          </div>
          <p className="mt-1 font-mono text-xs text-text-secondary">
            Visual quality execution history for {currentApp.name}. Click any row to inspect screenshots, overlays, and
            video.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 font-mono text-2xs"
            render={<AppLink to="/app/$appSlug/tests" />}
          >
            <FlaskConical className="size-3.5" />
            Tests
          </Button>
          <Button
            variant="accent"
            size="sm"
            className="gap-1.5 font-mono text-2xs"
            disabled={runSuite.isPending}
            onClick={() => runSuite.mutate({ applicationId: currentApp.id })}
          >
            {runSuite.isPending ? <BrailleSpinner animation="braille" size="sm" /> : <Play className="size-3.5" />}
            {runSuite.isPending ? "Starting..." : "Run All"}
          </Button>
        </div>
      </header>

      <div className="grid shrink-0 grid-cols-2 gap-4 lg:grid-cols-4">
        <MetricCard className="border border-border-dim bg-surface-raised p-4">
          <MetricLabel>
            <span>Pass rate</span>
            <Activity className="size-3.5 text-text-secondary" />
          </MetricLabel>
          <MetricValue className="tabular-nums text-text-primary">
            {summary.passRate != null ? (
              <>
                {summary.passRate}
                <span className="ml-1 text-sm font-normal text-text-secondary">%</span>
              </>
            ) : (
              "-"
            )}
          </MetricValue>
          <span className="font-mono text-2xs text-text-secondary">
            {summary.completed > 0 ? `${summary.passed} of ${summary.completed} completed` : "No completed runs"}
          </span>
        </MetricCard>

        <MetricCard className="border border-border-dim bg-surface-raised p-4">
          <MetricLabel>
            <span>Passed</span>
            <CheckCircle2 className="size-3.5 text-status-success" />
          </MetricLabel>
          <MetricValue className="tabular-nums text-status-success">{summary.passed}</MetricValue>
          <span className="font-mono text-2xs text-text-secondary">Verified green runs</span>
        </MetricCard>

        <MetricCard className="border border-border-dim bg-surface-raised p-4">
          <MetricLabel>
            <span>Failed</span>
            <XCircle className={cn("size-3.5", summary.failed > 0 ? "text-status-critical" : "text-text-secondary")} />
          </MetricLabel>
          <MetricValue
            className={cn("tabular-nums", summary.failed > 0 ? "text-status-critical" : "text-text-primary")}
          >
            {summary.failed}
          </MetricValue>
          <span className="font-mono text-2xs text-text-secondary">Runs needing review</span>
        </MetricCard>

        <MetricCard className="border border-border-dim bg-surface-raised p-4">
          <MetricLabel>
            <span>Running / Queued</span>
            <Clock className="size-3.5 text-text-secondary" />
          </MetricLabel>
          <MetricValue className="tabular-nums text-text-primary">{summary.active}</MetricValue>
          <span className="truncate font-mono text-2xs text-text-secondary">
            {summary.latestCreatedAt != null ? `Latest ${formatRelativeTime(summary.latestCreatedAt)}` : "No runs yet"}
          </span>
        </MetricCard>
      </div>

      <Panel className="min-h-0 flex-1">
        <PanelHeader className="flex flex-wrap items-center gap-3">
          <Activity className="size-3.5 text-text-secondary" />
          <PanelTitle>Execution history</PanelTitle>

          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter runs by status">
            {STATUS_FILTERS.map((filter) => {
              const isSelected = statusFilter === filter.value;
              const count = filterCount(summary, filter.value);
              return (
                <Button
                  key={filter.value}
                  type="button"
                  size="xs"
                  variant={isSelected ? "default" : "outline"}
                  aria-pressed={isSelected}
                  className="gap-1.5 font-mono text-3xs uppercase tracking-wider"
                  onClick={() => setStatusFilter(filter.value)}
                >
                  {filter.label}
                  <span className="tabular-nums opacity-80">{count}</span>
                </Button>
              );
            })}
          </div>

          <div className="relative ml-auto w-64 max-w-full">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-text-secondary" />
            <Input
              type="search"
              placeholder="Filter by test name..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 pl-8 text-sm"
            />
          </div>
        </PanelHeader>

        <PanelBody className="min-h-0 flex-1 overflow-hidden p-0">
          <SortableTable
            virtualized
            estimatedRowHeight={53}
            data={filteredGenerations}
            columns={columns}
            renderRow={(gen, { rowProps, children }) => (
              <AppLink
                key={gen.id}
                to="/app/$appSlug/generations/$generationId"
                params={{ generationId: gen.id }}
                {...rowProps}
              >
                {children}
              </AppLink>
            )}
            emptyMessage={emptyMessage}
          />
        </PanelBody>
      </Panel>
    </div>
  );
}

function RunsPageSkeleton() {
  return (
    <div className="flex h-full min-h-0 flex-col gap-6">
      <header className="flex items-start justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-8 w-32" />
          <Skeleton className="h-4 w-72" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-8 w-20" />
          <Skeleton className="h-8 w-24" />
        </div>
      </header>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {["m-1", "m-2", "m-3", "m-4"].map((id) => (
          <Skeleton key={id} className="h-24 w-full" />
        ))}
      </div>
      <Panel>
        <PanelHeader className="flex items-center gap-2">
          <Activity className="size-3.5 text-text-secondary" />
          <PanelTitle>Execution history</PanelTitle>
        </PanelHeader>
        <PanelBody className="p-4">
          <TableSkeleton rows={6} />
        </PanelBody>
      </Panel>
    </div>
  );
}

function RunsPage() {
  return <RunsContent />;
}
