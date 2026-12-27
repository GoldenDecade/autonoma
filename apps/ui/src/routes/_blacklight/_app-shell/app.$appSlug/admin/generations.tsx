import {
  Badge,
  type ColumnDef,
  Input,
  Panel,
  PanelBody,
  PanelHeader,
  PanelTitle,
  SortableTable,
  TableSkeleton,
} from "@autonoma/blacklight";
import { LightningIcon } from "@phosphor-icons/react/Lightning";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/MagnifyingGlass";
import { createFileRoute } from "@tanstack/react-router";
import { formatDate } from "lib/format";
import { toGenerationBadgeVariant, toGenerationStatusLabel } from "lib/generation-status";
import { ensureGenerationsListData, useGenerations } from "lib/query/generations.queries";
import { useState } from "react";
import { AppLink } from "../../-app-link";

export const Route = createFileRoute("/_blacklight/_app-shell/app/$appSlug/admin/generations")({
  loader: ({ context, params: { appSlug } }) => {
    const app = context.applications.find((a) => a.slug === appSlug);
    if (app == null) return;
    return ensureGenerationsListData(context.queryClient, app.id);
  },
  component: GenerationsPage,
  pendingComponent: GenerationsTableSkeleton,
});

type GenerationItem = ReturnType<typeof useGenerations>["data"][number];

function GenerationsTable() {
  const [search, setSearch] = useState("");
  const { data: generations } = useGenerations();

  const query = search.trim().toLowerCase();
  const filteredGenerations =
    query === "" ? generations : generations.filter((gen) => gen.testName.toLowerCase().includes(query));

  const columns: ColumnDef<GenerationItem, unknown>[] = [
    {
      id: "name",
      accessorKey: "testName",
      header: "用例名称",
      size: 400,
      enableSorting: true,
      cell: ({ row }) => (
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-sm font-medium text-text-primary">{row.original.testName}</span>
          <div className="flex items-center gap-2">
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
      header: "状态",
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
      header: "步骤数",
      size: 100,
      enableSorting: true,
      cell: ({ row }) => <span className="text-sm text-text-secondary">{row.original.stepCount}</span>,
    },
    {
      id: "createdAt",
      accessorKey: "createdAt",
      header: "创建时间",
      size: 160,
      enableSorting: true,
      cell: ({ row }) => (
        <span className="whitespace-nowrap text-sm text-text-secondary">{formatDate(row.original.createdAt)}</span>
      ),
    },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Panel className="min-h-0 flex-1">
        <PanelHeader className="flex items-center gap-2">
          <LightningIcon size={14} className="text-text-secondary" />
          <PanelTitle>全部生成记录</PanelTitle>
          <span className="ml-auto whitespace-nowrap font-mono text-2xs tabular-nums text-text-secondary">
            共 {filteredGenerations.length} 条
          </span>
          <div className="relative w-64 max-w-full">
            <MagnifyingGlassIcon
              size={14}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-secondary"
            />
            <Input
              type="search"
              placeholder="按名称筛选..."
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
            emptyMessage={query === "" ? "暂无生成记录。" : "没有符合筛选条件的生成记录。"}
          />
        </PanelBody>
      </Panel>
    </div>
  );
}

function GenerationsTableSkeleton() {
  return (
    <Panel>
      <PanelHeader className="flex items-center gap-2">
        <LightningIcon size={14} className="text-text-secondary" />
        <PanelTitle>全部生成记录</PanelTitle>
      </PanelHeader>
      <PanelBody className="p-4">
        <TableSkeleton rows={6} />
      </PanelBody>
    </Panel>
  );
}

function GenerationsPage() {
  return (
    <div className="flex h-full min-h-0 flex-col gap-6">
      <header>
        <h1 className="text-2xl font-medium tracking-tight text-text-primary">生成记录</h1>
        <p className="mt-1 font-mono text-xs text-text-secondary">仅管理员可见：此应用的全部生成记录。</p>
      </header>

      <GenerationsTable />
    </div>
  );
}
