import {
  Badge,
  BrailleSpinner,
  Button,
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  Input,
  Label,
  Panel,
  PanelBody,
  PanelHeader,
  PanelTitle,
  ScrollArea,
  Separator,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  ZeroState,
  cn,
} from "@autonoma/blacklight";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/ArrowsClockwise";
import { BroadcastIcon } from "@phosphor-icons/react/Broadcast";
import { CaretDownIcon } from "@phosphor-icons/react/CaretDown";
import { ClockIcon } from "@phosphor-icons/react/Clock";
import { FingerprintIcon } from "@phosphor-icons/react/Fingerprint";
import { FlaskIcon } from "@phosphor-icons/react/Flask";
import { GlobeIcon } from "@phosphor-icons/react/Globe";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/MagnifyingGlass";
import { PencilSimpleIcon } from "@phosphor-icons/react/PencilSimple";
import { PlusIcon } from "@phosphor-icons/react/Plus";
import { TrashIcon } from "@phosphor-icons/react/Trash";
import { WarningIcon } from "@phosphor-icons/react/Warning";
import { WebhooksLogoIcon } from "@phosphor-icons/react/WebhooksLogo";
import { XIcon } from "@phosphor-icons/react/X";
import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { RouteErrorState } from "components/route-error-state";
import { DryRunOutcomeNote } from "components/scenarios/dry-run-outcome-note";
import { ScenarioInstancesList } from "components/scenarios/scenario-instances-list";
import { useAuth } from "lib/auth";
import { type DryRunOutcome, formatDryRunError } from "lib/format-dry-run-error";
import { useAPIMutation } from "lib/query/api-queries";
import { ensureScenariosData } from "lib/query/scenarios.queries";
import { type RouterOutputs, trpc } from "lib/trpc";
import { SURFACE_COPY } from "lib/zero-state/copy";
import { Suspense, useState } from "react";
import { SettingsScroll } from "../-settings-scroll";
import { useCurrentApplication } from "../../../-use-current-application";

export const Route = createFileRoute("/_blacklight/_app-shell/app/$appSlug/settings/scenarios/")({
  loader: ({ context, params: { appSlug } }) => {
    const app = context.applications.find((a) => a.slug === appSlug);
    if (app == null) return;
    return ensureScenariosData(context.queryClient, app.id);
  },
  errorComponent: ({ reset }) => (
    <RouteErrorState message="无法加载测试场景。" reset={reset}>
      此处显示的是 Autonoma 已发现的记录，而非实时调用你的端点；仅在执行“发现”操作时才会访问该端点。
    </RouteErrorState>
  ),
  pendingComponent: ScenariosPending,
  component: ScenariosPage,
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatRelativeTime(date: Date): string {
  const now = Date.now();
  const diffMs = now - date.getTime();
  const diffSeconds = Math.floor(diffMs / 1000);
  const diffMinutes = Math.floor(diffSeconds / 60);
  const diffHours = Math.floor(diffMinutes / 60);
  const diffDays = Math.floor(diffHours / 24);
  if (diffSeconds < 60) return "刚刚";
  if (diffMinutes < 60) return `${diffMinutes} 分钟前`;
  if (diffHours < 24) return `${diffHours} 小时前`;
  if (diffDays < 30) return `${diffDays} 天前`;
  return date.toLocaleDateString("zh-CN", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

type WebhookActionType = "DISCOVER" | "UP" | "DOWN";

function webhookActionBadgeVariant(action: WebhookActionType): "outline" | "success" | "warn" {
  switch (action) {
    case "DISCOVER":
      return "outline";
    case "UP":
      return "success";
    case "DOWN":
      return "warn";
  }
}

// ---------------------------------------------------------------------------
// Table header style
// ---------------------------------------------------------------------------

const TH = "px-4 py-2.5 text-left font-mono text-2xs font-medium uppercase tracking-widest text-text-secondary";

// ---------------------------------------------------------------------------
// Configure Webhook Dialog
// ---------------------------------------------------------------------------

function ConfigureWebhookDialog({
  open,
  onOpenChange,
  applicationId,
  deploymentId,
  initialUrl,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  applicationId: string;
  deploymentId?: string;
  initialUrl?: string;
}) {
  const queryClient = useQueryClient();
  const [webhookUrl, setWebhookUrl] = useState(initialUrl ?? "");
  const [customHeaders, setCustomHeaders] = useState<Array<{ key: string; value: string }>>([]);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const configureWebhook = useAPIMutation({
    ...trpc.scenarios.configureWebhook.mutationOptions({
      onSettled: () => {
        void queryClient.invalidateQueries({
          queryKey: trpc.scenarios.list.queryKey({ applicationId }),
        });
        void queryClient.invalidateQueries({
          queryKey: trpc.scenarios.listWebhookCalls.queryKey({
            applicationId,
          }),
        });
        void queryClient.invalidateQueries({
          queryKey: ["applications"],
        });
      },
    }),
    successToast: { title: "Webhook 已配置" },
  });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (deploymentId == null) return;

    const headersRecord: Record<string, string> = {};
    for (const h of customHeaders) {
      if (h.key.length > 0) headersRecord[h.key] = h.value;
    }
    const webhookHeaders = Object.keys(headersRecord).length > 0 ? headersRecord : undefined;

    configureWebhook.mutate(
      { applicationId, deploymentId, webhookUrl, webhookHeaders },
      {
        onSuccess: () => {
          onOpenChange(false);
        },
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>配置 Webhook</DialogTitle>
          <DialogDescription>请输入测试场景端点的 Webhook URL。</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit}>
          <DialogBody className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="webhook-url">Webhook URL</Label>
              <Input
                id="webhook-url"
                type="url"
                placeholder="https://your-app.com/api/scenarios"
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                required
              />
            </div>

            {/* Advanced: Custom Headers */}
            <div>
              <button
                type="button"
                onClick={() => setShowAdvanced((prev) => !prev)}
                className="flex items-center gap-1.5 font-mono text-2xs text-text-secondary transition-colors hover:text-text-primary"
              >
                <CaretDownIcon
                  size={12}
                  className={cn("transition-transform", showAdvanced ? "rotate-0" : "-rotate-90")}
                />
                高级
              </button>

              {showAdvanced && (
                <div className="mt-3 space-y-3">
                  <label className="font-mono text-2xs uppercase tracking-widest text-text-secondary">
                    自定义请求头
                  </label>
                  {customHeaders.map((header, index) => (
                    <div key={index} className="flex items-center gap-2">
                      <Input
                        type="text"
                        value={header.key}
                        onChange={(e) => {
                          const next = [...customHeaders];
                          next[index] = { ...header, key: e.target.value };
                          setCustomHeaders(next);
                        }}
                        placeholder="请求头名称"
                        className="flex-1"
                      />
                      <Input
                        type="text"
                        value={header.value}
                        onChange={(e) => {
                          const next = [...customHeaders];
                          next[index] = { ...header, value: e.target.value };
                          setCustomHeaders(next);
                        }}
                        placeholder="值"
                        className="flex-1"
                      />
                      <button
                        type="button"
                        onClick={() => setCustomHeaders(customHeaders.filter((_, i) => i !== index))}
                        className="flex size-9 shrink-0 items-center justify-center text-text-secondary transition-colors hover:text-status-critical"
                      >
                        <TrashIcon size={14} />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => setCustomHeaders([...customHeaders, { key: "", value: "" }])}
                    className="flex items-center gap-1.5 font-mono text-2xs text-text-secondary transition-colors hover:text-primary-ink"
                  >
                    <PlusIcon size={12} />
                    添加请求头
                  </button>
                </div>
              )}
            </div>
          </DialogBody>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>取消</DialogClose>
            <Button type="submit" disabled={configureWebhook.isPending}>
              {configureWebhook.isPending ? "保存中..." : "保存"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Remove Webhook Dialog
// ---------------------------------------------------------------------------

function RemoveWebhookDialog({
  open,
  onOpenChange,
  applicationId,
  deploymentId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  applicationId: string;
  deploymentId: string;
}) {
  const queryClient = useQueryClient();

  const removeWebhook = useAPIMutation({
    ...trpc.scenarios.removeWebhook.mutationOptions({
      onSettled: () => {
        void queryClient.invalidateQueries({
          queryKey: trpc.scenarios.list.queryKey({ applicationId }),
        });
        void queryClient.invalidateQueries({
          queryKey: trpc.scenarios.listWebhookCalls.queryKey({
            applicationId,
          }),
        });
        void queryClient.invalidateQueries({
          queryKey: ["applications"],
        });
      },
    }),
    successToast: { title: "Webhook 已移除" },
  });

  function handleConfirm() {
    removeWebhook.mutate(
      { applicationId, deploymentId },
      {
        onSuccess: () => {
          onOpenChange(false);
        },
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>移除 Webhook</DialogTitle>
          <DialogDescription>
            此操作将移除 Webhook 配置并删除所有已发现的测试场景，且无法撤销。
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>取消</DialogClose>
          <Button variant="destructive" onClick={handleConfirm} disabled={removeWebhook.isPending}>
            {removeWebhook.isPending ? "移除中..." : "移除"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Webhook Status Bar
// ---------------------------------------------------------------------------

/**
 * The endpoint half of this page: the URL Autonoma calls to provision test data. It is application
 * configuration, so it reads as a config panel rather than a strip above a tool - everything below it is
 * what came back from this endpoint, and none of it exists until this is set.
 */
function SdkEndpointPanel({
  webhookUrl,
  applicationId,
  deploymentId,
  onConfigure,
  onRemove,
}: {
  webhookUrl: string;
  applicationId: string;
  deploymentId: string;
  onConfigure: () => void;
  onRemove: () => void;
}) {
  const queryClient = useQueryClient();

  const discover = useAPIMutation({
    ...trpc.scenarios.discover.mutationOptions({
      onSettled: () => {
        void queryClient.invalidateQueries({
          queryKey: trpc.scenarios.list.queryKey({ applicationId }),
        });
        void queryClient.invalidateQueries({
          queryKey: trpc.scenarios.listWebhookCalls.queryKey({
            applicationId,
          }),
        });
      },
    }),
    successToast: { title: "测试场景已发现" },
  });

  function handleDiscover() {
    discover.mutate({ applicationId, deploymentId });
  }

  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>SDK 端点</PanelTitle>
      </PanelHeader>
      <PanelBody className="space-y-4">
        <p className="text-xs text-text-secondary">
          Autonoma 调用该端点以准备和清理测试数据。执行“发现”会询问其支持的测试场景，下方所有内容均来自此 URL。
        </p>

        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border-dim bg-surface-base px-4 py-3">
          <GlobeIcon size={16} className="shrink-0 text-text-secondary" />
          <span className="min-w-0 flex-1 truncate font-mono text-sm text-text-secondary">{webhookUrl}</span>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleDiscover} disabled={discover.isPending}>
              {discover.isPending ? (
                <BrailleSpinner animation="braille" size="sm" />
              ) : (
                <MagnifyingGlassIcon size={14} />
              )}
              发现
            </Button>
            <Button variant="outline" size="sm" onClick={onConfigure}>
              <ArrowsClockwiseIcon size={14} />
              配置
            </Button>
            <Button variant="outline" size="sm" onClick={onRemove}>
              <TrashIcon size={14} />
              移除
            </Button>
          </div>
        </div>
      </PanelBody>
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Scenario Drawer
// ---------------------------------------------------------------------------

type ScenarioData = {
  id: string;
  name: string;
  description?: string | null;
  lastSeenFingerprint?: string | null;
  lastDiscoveredAt?: Date | string | null;
  fingerprintChangedAt?: Date | string | null;
  isDisabled?: boolean;
  createdAt?: Date | string;
};

type RecipeUpdateResult = RouterOutputs["scenarios"]["updateRecipe"];

function formatShortId(value: string | null | undefined): string {
  if (value == null) return "-";
  return value.slice(0, 12);
}

function ScenarioRecipeEditor({ scenarioId, applicationId }: { scenarioId: string; applicationId: string }) {
  const { isAdmin } = useAuth();
  const queryClient = useQueryClient();
  const [isEditing, setIsEditing] = useState(false);
  const [editValue, setEditValue] = useState("");
  const [jsonError, setJsonError] = useState<string | undefined>(undefined);
  const [lastUpdate, setLastUpdate] = useState<RecipeUpdateResult | undefined>(undefined);

  const { data, isLoading } = useQuery(
    trpc.scenarios.getRecipe.queryOptions({ applicationId, scenarioId }, { enabled: isAdmin }),
  );

  const updateRecipe = useAPIMutation({
    ...trpc.scenarios.updateRecipe.mutationOptions({
      onSettled: () => {
        void queryClient.invalidateQueries({
          queryKey: trpc.scenarios.getRecipe.queryKey({ applicationId, scenarioId }),
        });
        void queryClient.invalidateQueries({
          queryKey: trpc.scenarios.list.queryKey({ applicationId }),
        });
      },
    }),
    successToast: { title: "配方已更新" },
  });

  if (!isAdmin) return null;

  function handleEdit() {
    setEditValue(JSON.stringify(data?.fixtureJson, null, 2) ?? "");
    setJsonError(undefined);
    setLastUpdate(undefined);
    setIsEditing(true);
  }

  function handleSave() {
    try {
      JSON.parse(editValue);
    } catch {
      setJsonError("JSON 语法无效");
      return;
    }
    setJsonError(undefined);
    updateRecipe.mutate(
      {
        applicationId,
        scenarioId,
        fixtureJson: editValue,
        // The revision this edit started from. If an agent changed the recipe while the
        // editor was open, the save is rejected rather than silently discarding its work.
        baseFingerprint: data?.activeRecipeVersion?.fingerprint,
      },
      {
        onSuccess: (result) => {
          setLastUpdate(result);
          setIsEditing(false);
        },
      },
    );
  }

  function handleCancel() {
    setIsEditing(false);
    setJsonError(undefined);
  }

  if (isLoading) {
    return (
      <div className="flex flex-col gap-3">
        <span className="font-mono text-3xs font-medium uppercase tracking-wider text-text-secondary">配方</span>
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  if (data?.fixtureJson == null) {
    return (
      <div className="flex flex-col gap-3">
        <span className="font-mono text-3xs font-medium uppercase tracking-wider text-text-secondary">配方</span>
        <p className="font-mono text-2xs text-text-secondary">暂无配方。</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <span className="font-mono text-3xs font-medium uppercase tracking-wider text-text-secondary">
          管理员配方调试
        </span>
        {!isEditing && (
          <Button variant="ghost" size="icon-xs" onClick={handleEdit}>
            <PencilSimpleIcon size={14} />
          </Button>
        )}
      </div>

      <div className="flex flex-col divide-y divide-border-dim border border-border-dim">
        <div className="flex items-center justify-between gap-4 px-3 py-2.5">
          <span className="font-mono text-2xs text-text-secondary">当前生效配方</span>
          <span className="font-mono text-2xs text-text-secondary">
            {formatShortId(data.activeRecipeVersion?.id)} / {formatShortId(data.activeRecipeVersion?.snapshotId)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 px-3 py-2.5">
          <span className="font-mono text-2xs text-text-secondary">主分支快照</span>
          <span className="font-mono text-2xs text-text-secondary">
            生效中 {formatShortId(data.mainBranch.activeSnapshotId)} / 待发布{" "}
            {formatShortId(data.mainBranch.pendingSnapshotId)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 px-3 py-2.5">
          <span className="font-mono text-2xs text-text-secondary">待发布配方记录</span>
          <span className="font-mono text-2xs text-text-secondary">
            {data.mainBranch.pendingSnapshotId == null
              ? "无待发布快照"
              : data.pendingRecipeVersionExists
                ? "已存在"
                : "保存时自动创建"}
          </span>
        </div>
        {data.activeRecipeVersion?.updatedAt != null && (
          <div className="flex items-center justify-between gap-4 px-3 py-2.5">
            <span className="font-mono text-2xs text-text-secondary">最后更新</span>
            <span className="font-mono text-2xs text-text-secondary">
              {formatRelativeTime(new Date(data.activeRecipeVersion.updatedAt))}
            </span>
          </div>
        )}
      </div>

      {lastUpdate != null && (
        <div className="flex flex-col gap-1.5 border border-border-dim px-3 py-2.5">
          <span className="font-mono text-3xs font-medium uppercase tracking-wider text-text-secondary">上次保存</span>
          {lastUpdate.updatedRecipeVersions.map((version) => (
            <div key={`${version.target}-${version.id}`} className="flex items-center justify-between gap-3">
              {/* `main-active` is the target a test run actually reads, so it is the one worth highlighting. */}
              <Badge variant={version.target === "main-active" ? "success" : "outline"}>{version.target}</Badge>
              <span className="font-mono text-2xs text-text-secondary">
                {formatShortId(version.id)} / {formatShortId(version.snapshotId)}
              </span>
            </div>
          ))}
        </div>
      )}

      {isEditing ? (
        <div className="flex flex-col gap-2">
          <Textarea
            value={editValue}
            onChange={(e) => {
              setEditValue(e.target.value);
              setJsonError(undefined);
            }}
            className="min-h-64 resize-y font-mono text-xs"
          />
          {jsonError != null && <p className="font-mono text-2xs text-status-critical">{jsonError}</p>}
          {/* A rejected save lists every problem on its own line - keep the breaks, or the
              list collapses into one unreadable run and the reason for the rejection is lost. */}
          {updateRecipe.error != null && (
            <p className="whitespace-pre-wrap break-words font-mono text-2xs text-status-critical">
              {updateRecipe.error.message}
            </p>
          )}
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={handleSave} disabled={updateRecipe.isPending}>
              {updateRecipe.isPending ? "保存中..." : "保存"}
            </Button>
            <Button variant="outline" size="sm" onClick={handleCancel} disabled={updateRecipe.isPending}>
              取消
            </Button>
          </div>
        </div>
      ) : (
        <pre className="overflow-auto rounded border border-border-dim bg-surface-raised p-3 font-mono text-xs leading-relaxed text-text-secondary">
          {JSON.stringify(data.fixtureJson, null, 2)}
        </pre>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Scenario Drawer
// ---------------------------------------------------------------------------

function ScenarioDrawer({
  scenario,
  applicationId,
  open,
  onOpenChange,
}: {
  scenario: ScenarioData;
  applicationId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Drawer side="right" open={open} onOpenChange={onOpenChange}>
      <DrawerBackdrop />
      <DrawerContent side="right" className="flex w-[480px] max-w-[90vw] flex-col gap-0 p-0">
        <div className="flex shrink-0 items-start justify-between gap-4 px-6 py-5">
          <div className="flex flex-col gap-1">
            <span className="font-mono text-3xs font-medium uppercase tracking-wider text-text-secondary">
              测试场景
            </span>
            <h2 className="font-sans text-base font-semibold text-text-primary">{scenario.name}</h2>
            {scenario.isDisabled === true && (
              <Badge variant="secondary" className="w-fit">
                已禁用
              </Badge>
            )}
          </div>
          <DrawerClose render={<Button variant="ghost" size="icon-xs" className="mt-0.5 shrink-0" />}>
            <XIcon size={14} />
          </DrawerClose>
        </div>

        <Separator />

        <ScrollArea className="flex-1">
          <div className="flex flex-col gap-6 px-6 py-5">
            {scenario.description != null && (
              <div className="flex flex-col gap-1.5">
                <span className="font-mono text-3xs font-medium uppercase tracking-wider text-text-secondary">
                  描述
                </span>
                <p className="font-sans text-sm leading-relaxed text-text-secondary">{scenario.description}</p>
              </div>
            )}

            <div className="flex flex-col gap-3">
              <span className="font-mono text-3xs font-medium uppercase tracking-wider text-text-secondary">
                详情
              </span>
              <div className="flex flex-col divide-y divide-border-dim border border-border-dim">
                {scenario.lastSeenFingerprint != null && (
                  <div className="flex items-center justify-between gap-4 px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <FingerprintIcon size={13} className="shrink-0 text-text-secondary" />
                      <span className="font-mono text-2xs text-text-secondary">指纹</span>
                    </div>
                    <span className="font-mono text-2xs text-text-primary">{scenario.lastSeenFingerprint}</span>
                  </div>
                )}
                {scenario.lastDiscoveredAt != null && (
                  <div className="flex items-center justify-between gap-4 px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <ClockIcon size={13} className="shrink-0 text-text-secondary" />
                      <span className="font-mono text-2xs text-text-secondary">最近发现</span>
                    </div>
                    <span className="font-mono text-2xs text-text-secondary">
                      {formatRelativeTime(new Date(scenario.lastDiscoveredAt))}
                    </span>
                  </div>
                )}
                {scenario.fingerprintChangedAt != null && (
                  <div className="flex items-center justify-between gap-4 px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <ClockIcon size={13} className="shrink-0 text-text-secondary" />
                      <span className="font-mono text-2xs text-text-secondary">指纹变更</span>
                    </div>
                    <span className="font-mono text-2xs text-text-secondary">
                      {formatRelativeTime(new Date(scenario.fingerprintChangedAt))}
                    </span>
                  </div>
                )}
                {scenario.createdAt != null && (
                  <div className="flex items-center justify-between gap-4 px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <ClockIcon size={13} className="shrink-0 text-text-secondary" />
                      <span className="font-mono text-2xs text-text-secondary">创建时间</span>
                    </div>
                    <span className="font-mono text-2xs text-text-secondary">
                      {formatRelativeTime(new Date(scenario.createdAt))}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-3">
              <span className="font-mono text-3xs font-medium uppercase tracking-wider text-text-secondary">
                实例
              </span>
              <Suspense fallback={<InstancesDrawerSkeleton />}>
                <ScenarioInstancesList scenarioId={scenario.id} />
              </Suspense>
            </div>

            <ScenarioRecipeEditor scenarioId={scenario.id} applicationId={applicationId} />
          </div>
        </ScrollArea>
      </DrawerContent>
    </Drawer>
  );
}

function InstancesDrawerSkeleton() {
  return (
    <div className="flex flex-col gap-2">
      <Skeleton className="h-14 w-full" />
      <Skeleton className="h-14 w-full" />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Scenario Row
// ---------------------------------------------------------------------------

function ScenarioRow({ scenario, applicationId }: { scenario: ScenarioData; applicationId: string }) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [outcome, setOutcome] = useState<DryRunOutcome | undefined>(undefined);
  const queryClient = useQueryClient();

  const dryRun = useAPIMutation({
    ...trpc.scenarios.dryRun.mutationOptions({
      onSettled: () => {
        void queryClient.invalidateQueries({
          queryKey: trpc.scenarios.listWebhookCalls.queryKey({ applicationId }),
        });
        void queryClient.invalidateQueries({
          queryKey: trpc.scenarios.listInstances.queryKey({ scenarioId: scenario.id }),
        });
      },
    }),
    // No successToast: the procedure RESOLVING only means the request completed - the run
    // itself reports its own pass/fail in the payload, so a blanket "Dry run passed" toast
    // announced success on runs that had just failed. The outcome is rendered on the row
    // instead, where a failure's reason stays put rather than expiring with a toast.
    onSuccess: (data) => setOutcome({ success: data.success, phase: data.phase, error: formatDryRunError(data.error) }),
    // A throw means the run never reached the SDK (most often a recipe that would not
    // resolve), so there is no instance and no preview log to read afterwards.
    onError: (error) => setOutcome({ success: false, error: formatDryRunError(error) }),
    errorToast: { title: "试运行失败" },
  });

  function handleDryRun(e: React.MouseEvent) {
    e.stopPropagation();
    setOutcome(undefined);
    dryRun.mutate({ applicationId, scenarioId: scenario.id });
  }

  return (
    <>
      <tr
        className="cursor-pointer border-b border-border-dim transition-colors hover:bg-surface-raised"
        onClick={() => setDrawerOpen(true)}
      >
        <td className="px-4 py-3">
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-sm font-medium text-text-primary">{scenario.name}</span>
            {scenario.description != null && (
              <span className="truncate text-2xs text-text-secondary">{scenario.description}</span>
            )}
          </div>
        </td>
        <td className="px-4 py-3">
          {scenario.lastSeenFingerprint != null ? (
            <div className="flex items-center gap-1.5">
              <FingerprintIcon size={14} className="shrink-0 text-text-secondary" />
              <span className="font-mono text-2xs text-text-secondary">
                {scenario.lastSeenFingerprint.slice(0, 12)}
              </span>
            </div>
          ) : (
            <span className="text-sm text-text-secondary">-</span>
          )}
        </td>
        <td className="px-4 py-3">
          {scenario.lastDiscoveredAt != null ? (
            <div className="flex items-center gap-1.5">
              <ClockIcon size={14} className="shrink-0 text-text-secondary" />
              <span className="text-sm text-text-secondary">
                {formatRelativeTime(new Date(scenario.lastDiscoveredAt))}
              </span>
            </div>
          ) : (
            <span className="text-sm text-text-secondary">-</span>
          )}
        </td>
        <td className="px-4 py-3">
          <Button variant="outline" size="sm" onClick={handleDryRun} disabled={dryRun.isPending}>
            {dryRun.isPending ? <BrailleSpinner animation="braille" size="sm" /> : <FlaskIcon size={14} />}
            试运行
          </Button>
        </td>
      </tr>
      {outcome != null && (
        <tr className="border-b border-border-dim">
          <td colSpan={4} className="px-4 pb-3">
            <DryRunOutcomeNote outcome={outcome} />
          </td>
        </tr>
      )}
      <ScenarioDrawer
        scenario={scenario}
        applicationId={applicationId}
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// Scenarios Table
// ---------------------------------------------------------------------------

function ScenariosTable({ applicationId }: { applicationId: string }) {
  const { data: scenarios } = useSuspenseQuery(
    trpc.scenarios.list.queryOptions({ applicationId }, { refetchInterval: 10000 }),
  );

  if (scenarios.length === 0) {
    return (
      <ZeroState
        variant="bare"
        icon={<BroadcastIcon size={28} />}
        title={SURFACE_COPY.scenarios_endpoint.empty.title}
        description={SURFACE_COPY.scenarios_endpoint.empty.description}
      />
    );
  }

  return (
    <div className="overflow-auto">
      <table className="w-full min-w-100 table-fixed text-sm">
        <thead className="sticky top-0 z-10 border-b border-border-dim bg-surface-base">
          <tr>
            <th className={`${TH} w-4/12`}>测试场景</th>
            <th className={`${TH} w-3/12`}>指纹</th>
            <th className={`${TH} w-3/12`}>最近发现</th>
            <th className={`${TH} w-2/12`} />
          </tr>
        </thead>
        <tbody>
          {scenarios.map((scenario) => (
            <ScenarioRow key={scenario.id} scenario={scenario} applicationId={applicationId} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Webhook Calls Table
// ---------------------------------------------------------------------------

function truncateBody(body: unknown): string {
  if (body == null) return "-";
  const json = JSON.stringify(body);
  if (json.length <= 80) return json;
  return `${json.slice(0, 80)}…`;
}

function WebhookCallsTable({ applicationId }: { applicationId: string }) {
  const { data: calls } = useSuspenseQuery(
    trpc.scenarios.listWebhookCalls.queryOptions({ applicationId }, { refetchInterval: 10000 }),
  );

  if (calls.length === 0) {
    return (
      <ZeroState
        variant="bare"
        icon={<GlobeIcon size={28} />}
        title="暂无调用记录。"
        description="Autonoma 向你的端点发起的每次调用及其响应结果都会记录在此处。"
      />
    );
  }

  return (
    <div className="overflow-auto">
      <table className="w-full min-w-100 table-fixed text-sm">
        <thead className="sticky top-0 z-10 border-b border-border-dim bg-surface-base">
          <tr>
            <th className={`${TH} w-2/12`}>操作</th>
            <th className={`${TH} w-1/12`}>状态</th>
            <th className={`${TH} w-1/12`}>耗时</th>
            <th className={`${TH} w-4/12`}>响应体</th>
            <th className={`${TH} w-2/12`}>错误</th>
            <th className={`${TH} w-2/12`}>时间</th>
          </tr>
        </thead>
        <tbody>
          {calls.map((call) => (
            <tr key={call.id} className="border-b border-border-dim last:border-0">
              <td className="px-4 py-2.5">
                <Badge variant={webhookActionBadgeVariant(call.action as WebhookActionType)}>{call.action}</Badge>
              </td>
              <td className="px-4 py-2.5">
                {call.statusCode != null ? (
                  <span
                    className={cn(
                      "font-mono text-sm",
                      call.statusCode >= 200 && call.statusCode < 300 ? "text-status-success" : "text-status-critical",
                    )}
                  >
                    {call.statusCode}
                  </span>
                ) : (
                  <span className="text-sm text-text-secondary">-</span>
                )}
              </td>
              <td className="px-4 py-2.5">
                {call.durationMs != null ? (
                  <span className="font-mono text-sm text-text-secondary">{call.durationMs}ms</span>
                ) : (
                  <span className="text-sm text-text-secondary">-</span>
                )}
              </td>
              <td className="px-4 py-2.5">
                {call.responseBody != null ? (
                  <span className="block truncate font-mono text-2xs text-text-secondary">
                    {truncateBody(call.responseBody)}
                  </span>
                ) : (
                  <span className="text-sm text-text-secondary">-</span>
                )}
              </td>
              <td className="px-4 py-2.5">
                {call.error != null ? (
                  <div className="flex items-center gap-1.5">
                    <WarningIcon size={14} className="shrink-0 text-status-critical" />
                    <span className="truncate text-sm text-status-critical">{call.error}</span>
                  </div>
                ) : (
                  <span className="text-sm text-text-secondary">-</span>
                )}
              </td>
              <td className="px-4 py-2.5">
                <span className="text-sm text-text-secondary">{formatRelativeTime(new Date(call.createdAt))}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Content Skeleton
// ---------------------------------------------------------------------------

/**
 * The whole destination while its loader runs. The settings rail is NOT here: it belongs to the parent
 * layout route, which keeps rendering it around this Outlet - so a slow destination can still be left by
 * clicking another one. Panel chrome is painted for real and only the contents stand in, since the chrome
 * is static and already known.
 */
function ScenariosPending() {
  return (
    <div className="flex flex-col gap-6">
      <Panel>
        <PanelHeader>
          <PanelTitle>SDK 端点</PanelTitle>
        </PanelHeader>
        <PanelBody className="space-y-4">
          <Skeleton className="h-8 w-full max-w-xl" />
          <Skeleton className="h-12 w-full" />
        </PanelBody>
      </Panel>
      <ContentSkeleton />
    </div>
  );
}

function ContentSkeleton() {
  return (
    <Panel>
      <PanelBody className="p-4">
        <div className="flex flex-col gap-3">
          {["sk-1", "sk-2", "sk-3", "sk-4", "sk-5"].map((id) => (
            <Skeleton key={id} className="h-10 w-full" />
          ))}
        </div>
      </PanelBody>
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Webhook Configured Content
// ---------------------------------------------------------------------------

function WebhookConfiguredContent({
  webhookUrl,
  applicationId,
  deploymentId,
}: {
  webhookUrl: string;
  applicationId: string;
  deploymentId: string;
}) {
  const [configureOpen, setConfigureOpen] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);

  return (
    <>
      <SdkEndpointPanel
        webhookUrl={webhookUrl}
        applicationId={applicationId}
        deploymentId={deploymentId}
        onConfigure={() => setConfigureOpen(true)}
        onRemove={() => setRemoveOpen(true)}
      />

      <Tabs defaultValue="scenarios">
        <TabsList>
          <TabsTrigger value="scenarios">
            <BroadcastIcon size={14} />
            测试场景
          </TabsTrigger>
          <TabsTrigger value="webhook-calls">
            <WebhooksLogoIcon size={14} />
            Webhook 调用
          </TabsTrigger>
        </TabsList>

        <TabsContent value="scenarios">
          <Panel>
            <PanelHeader className="flex items-center gap-2">
              <BroadcastIcon size={14} className="text-text-secondary" />
              <PanelTitle>已发现的测试场景</PanelTitle>
            </PanelHeader>
            <PanelBody className="p-0">
              <Suspense fallback={<ContentSkeleton />}>
                <ScenariosTable applicationId={applicationId} />
              </Suspense>
            </PanelBody>
          </Panel>
        </TabsContent>

        <TabsContent value="webhook-calls">
          <Panel>
            <PanelHeader className="flex items-center gap-2">
              <WebhooksLogoIcon size={14} className="text-text-secondary" />
              <PanelTitle>近期 Webhook 调用</PanelTitle>
            </PanelHeader>
            <PanelBody className="p-0">
              <Suspense fallback={<ContentSkeleton />}>
                <WebhookCallsTable applicationId={applicationId} />
              </Suspense>
            </PanelBody>
          </Panel>
        </TabsContent>
      </Tabs>

      <ConfigureWebhookDialog
        open={configureOpen}
        onOpenChange={setConfigureOpen}
        applicationId={applicationId}
        deploymentId={deploymentId}
        initialUrl={webhookUrl}
      />
      <RemoveWebhookDialog
        open={removeOpen}
        onOpenChange={setRemoveOpen}
        applicationId={applicationId}
        deploymentId={deploymentId}
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// No Environment Factory endpoint configured
// ---------------------------------------------------------------------------

/**
 * A zero state, not an empty one: nothing has ever been configured, so it has to say what the endpoint is for
 * rather than report a count of zero.
 */
function WebhookNotConfigured({ applicationId, deploymentId }: { applicationId: string; deploymentId?: string }) {
  const [configureOpen, setConfigureOpen] = useState(false);

  return (
    <>
      <Panel>
        <PanelBody className="p-0">
          <ZeroState
            variant="bare"
            icon={<WebhooksLogoIcon size={28} />}
            title={SURFACE_COPY.scenarios_endpoint.zero.title}
            description={SURFACE_COPY.scenarios_endpoint.zero.description}
            steps={SURFACE_COPY.scenarios_endpoint.zero.steps}
            action={{
              label: "配置 Webhook",
              icon: <WebhooksLogoIcon size={14} />,
              onClick: () => setConfigureOpen(true),
            }}
          />
        </PanelBody>
      </Panel>

      <ConfigureWebhookDialog
        open={configureOpen}
        onOpenChange={setConfigureOpen}
        applicationId={applicationId}
        deploymentId={deploymentId}
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

function ScenariosPage() {
  const app = useCurrentApplication();
  const deployment = app.mainBranch.deployment;
  const webhookUrl = deployment?.webhookUrl;
  const deploymentId = deployment?.id;
  const hasWebhook = webhookUrl != null && webhookUrl !== "" && deploymentId != null;

  return (
    <SettingsScroll className="flex flex-col gap-6">
      {hasWebhook ? (
        <WebhookConfiguredContent webhookUrl={webhookUrl} applicationId={app.id} deploymentId={deploymentId} />
      ) : (
        <WebhookNotConfigured applicationId={app.id} deploymentId={deploymentId} />
      )}
    </SettingsScroll>
  );
}
