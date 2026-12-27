import {
  Alert,
  AlertDescription,
  AlertTitle,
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
  Input,
  Label,
  Panel,
  PanelBody,
  PanelHeader,
  PanelTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
  Skeleton,
  Textarea,
} from "@autonoma/blacklight";
import { APPLICATION_INSTRUCTIONS_MAX_LENGTH } from "@autonoma/types";
import { GithubLogoIcon } from "@phosphor-icons/react/GithubLogo";
import { GlobeIcon } from "@phosphor-icons/react/Globe";
import { LinkBreakIcon } from "@phosphor-icons/react/LinkBreak";
import { PencilSimpleIcon } from "@phosphor-icons/react/PencilSimple";
import { createFileRoute } from "@tanstack/react-router";
import { DeleteApplicationDialog } from "components/delete-application-dialog";
import { useUpdateApplicationData, useUpdateApplicationSettings } from "lib/query/applications.queries";
import {
  useApplicationRepositoryFromGitHub,
  useGithubRepositories,
  useLinkRepository,
  useUnlinkRepository,
} from "lib/query/github.queries";
import { Suspense, useEffect, useState } from "react";
import { useCurrentApplication } from "../../-use-current-application";
import { SettingsScroll } from "./-settings-scroll";

export const Route = createFileRoute("/_blacklight/_app-shell/app/$appSlug/settings/")({
  component: SettingsPage,
});

const MAX_INSTRUCTIONS_LENGTH = APPLICATION_INSTRUCTIONS_MAX_LENGTH;

const EXAMPLE_INSTRUCTIONS = [
  "登录时始终使用邮箱 test-user@example.com。",
  "与页面交互前先关闭 Cookie 横幅。",
  "断言内容前先等待加载动画消失。",
  "应用默认使用深色模式，请勿切换主题设置。",
];

const EXAMPLE_TEST_SCOPE_GUIDELINES = [
  "不要为 /admin 模块生成测试用例。",
  "结账流程为核心业务链路，请优先覆盖。",
  "跳过依赖第三方邮件发送的测试用例。",
  "避免生成触及账单或真实支付接口的测试用例。",
];

function SettingsPage() {
  const currentApp = useCurrentApplication();
  const [savedInstructions, setSavedInstructions] = useState(currentApp.customInstructions ?? "");
  const [customInstructions, setCustomInstructions] = useState(currentApp.customInstructions ?? "");
  const [savedGuidelines, setSavedGuidelines] = useState(currentApp.testScopeGuidelines ?? "");
  const [testScopeGuidelines, setTestScopeGuidelines] = useState(currentApp.testScopeGuidelines ?? "");
  const updateSettings = useUpdateApplicationSettings();

  useEffect(() => {
    const instructions = currentApp.customInstructions ?? "";
    setSavedInstructions(instructions);
    setCustomInstructions(instructions);
  }, [currentApp.customInstructions]);

  useEffect(() => {
    const guidelines = currentApp.testScopeGuidelines ?? "";
    setSavedGuidelines(guidelines);
    setTestScopeGuidelines(guidelines);
  }, [currentApp.testScopeGuidelines]);

  const hasInstructionsChanges = customInstructions !== savedInstructions;
  const hasGuidelinesChanges = testScopeGuidelines !== savedGuidelines;

  function toNullable(value: string): string | null {
    const trimmed = value.trim();
    return trimmed === "" ? null : trimmed;
  }

  function handleSaveInstructions() {
    const normalized = customInstructions.trim();
    updateSettings.mutate(
      {
        id: currentApp.id,
        customInstructions: toNullable(customInstructions),
        testScopeGuidelines: toNullable(savedGuidelines),
      },
      {
        onSuccess: () => {
          setSavedInstructions(normalized);
          setCustomInstructions(normalized);
        },
      },
    );
  }

  function handleSaveGuidelines() {
    const normalized = testScopeGuidelines.trim();
    updateSettings.mutate(
      {
        id: currentApp.id,
        customInstructions: toNullable(savedInstructions),
        testScopeGuidelines: toNullable(testScopeGuidelines),
      },
      {
        onSuccess: () => {
          setSavedGuidelines(normalized);
          setTestScopeGuidelines(normalized);
        },
      },
    );
  }

  function handleResetInstructions() {
    setCustomInstructions(savedInstructions);
  }

  function handleResetGuidelines() {
    setTestScopeGuidelines(savedGuidelines);
  }

  return (
    <SettingsScroll className="space-y-4">
      <WebDeploymentPanel />
      <LinkedRepositoryPanel />

      <Panel>
        <PanelHeader>
          <PanelTitle>自定义 Agent 指令</PanelTitle>
        </PanelHeader>
        <PanelBody className="space-y-4">
          <p className="text-xs text-text-secondary">
            这些指令会随此应用的每次测试运行一同发送，可用于补充应用背景信息、设置默认行为或指定登录凭据。
          </p>

          <div className="space-y-2">
            <Label
              htmlFor="custom-instructions"
              className="font-mono text-2xs uppercase tracking-widest text-text-secondary"
            >
              指令
            </Label>
            <Textarea
              id="custom-instructions"
              placeholder="请输入给测试 Agent 的自定义指令..."
              value={customInstructions}
              onChange={(e) => setCustomInstructions(e.target.value)}
              maxLength={MAX_INSTRUCTIONS_LENGTH}
              rows={8}
              className="resize-y font-mono text-xs"
            />
            <p className="text-right font-mono text-3xs text-text-secondary">
              {customInstructions.length} / {MAX_INSTRUCTIONS_LENGTH}
            </p>
          </div>

          <div className="rounded-md border border-border-dim bg-surface-base p-4">
            <p className="mb-3 font-mono text-2xs uppercase tracking-widest text-text-secondary">示例</p>
            <ul className="space-y-2">
              {EXAMPLE_INSTRUCTIONS.map((example) => (
                <li key={example} className="flex items-start gap-2 text-xs text-text-secondary">
                  <span className="mt-1.5 block size-1 shrink-0 rounded-full bg-text-tertiary" />
                  <span>{example}</span>
                </li>
              ))}
            </ul>
          </div>

          <Separator />

          <div className="flex items-center justify-end gap-2">
            <Button
              variant="outline"
              onClick={handleResetInstructions}
              disabled={!hasInstructionsChanges}
              aria-label="app-settings-instructions-reset"
            >
              重置
            </Button>
            <Button
              onClick={handleSaveInstructions}
              disabled={!hasInstructionsChanges || updateSettings.isPending}
              aria-label="app-settings-instructions-save"
            >
              {updateSettings.isPending ? "保存中..." : "保存更改"}
            </Button>
          </div>
        </PanelBody>
      </Panel>

      <Panel>
        <PanelHeader>
          <PanelTitle>测试范围指南</PanelTitle>
        </PanelHeader>
        <PanelBody className="space-y-4">
          <p className="text-xs text-text-secondary">
            这些指南供负责规划、生成和修改测试套件的 Agent 读取，可用于说明不应测试的内容或需要重点覆盖的区域。
          </p>

          <div className="space-y-2">
            <Label
              htmlFor="test-scope-guidelines"
              className="font-mono text-2xs uppercase tracking-widest text-text-secondary"
            >
              指南
            </Label>
            <Textarea
              id="test-scope-guidelines"
              placeholder="请输入给测试规划 Agent 的指南..."
              value={testScopeGuidelines}
              onChange={(e) => setTestScopeGuidelines(e.target.value)}
              maxLength={MAX_INSTRUCTIONS_LENGTH}
              rows={8}
              className="resize-y font-mono text-xs"
            />
            <p className="text-right font-mono text-3xs text-text-secondary">
              {testScopeGuidelines.length} / {MAX_INSTRUCTIONS_LENGTH}
            </p>
          </div>

          <div className="rounded-md border border-border-dim bg-surface-base p-4">
            <p className="mb-3 font-mono text-2xs uppercase tracking-widest text-text-secondary">示例</p>
            <ul className="space-y-2">
              {EXAMPLE_TEST_SCOPE_GUIDELINES.map((example) => (
                <li key={example} className="flex items-start gap-2 text-xs text-text-secondary">
                  <span className="mt-1.5 block size-1 shrink-0 rounded-full bg-text-tertiary" />
                  <span>{example}</span>
                </li>
              ))}
            </ul>
          </div>

          <Separator />

          <div className="flex items-center justify-end gap-2">
            <Button
              variant="outline"
              onClick={handleResetGuidelines}
              disabled={!hasGuidelinesChanges}
              aria-label="app-settings-guidelines-reset"
            >
              重置
            </Button>
            <Button
              onClick={handleSaveGuidelines}
              disabled={!hasGuidelinesChanges || updateSettings.isPending}
              aria-label="app-settings-guidelines-save"
            >
              {updateSettings.isPending ? "保存中..." : "保存更改"}
            </Button>
          </div>
        </PanelBody>
      </Panel>

      <Alert>
        <AlertTitle>生效方式</AlertTitle>
        <AlertDescription>
          Agent 指令会附加到每次测试运行的提示词中，并在执行阶段生效；测试范围指南供编写和修改测试套件的 Agent（差异分析、自愈、问题解决）读取。
        </AlertDescription>
      </Alert>

      <DangerZonePanel />
    </SettingsScroll>
  );
}

function ConfigureWebDeploymentDialog({
  open,
  onOpenChange,
  applicationId,
  initialUrl,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  applicationId: string;
  initialUrl: string;
}) {
  const [url, setUrl] = useState(initialUrl);
  const updateData = useUpdateApplicationData();

  useEffect(() => {
    if (open) setUrl(initialUrl);
  }, [open, initialUrl]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    updateData.mutate(
      { id: applicationId, architecture: "WEB", url: url.trim() },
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
          <DialogTitle>配置部署 URL</DialogTitle>
          <DialogDescription>请输入该应用运行测试用例时访问的前端 URL。</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit}>
          <DialogBody className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="web-deployment-url">URL</Label>
              <Input
                id="web-deployment-url"
                type="url"
                placeholder="https://your-app.com"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                required
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>取消</DialogClose>
            <Button type="submit" disabled={updateData.isPending || url.trim() === ""}>
              {updateData.isPending ? "保存中..." : "保存"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function WebDeploymentPanel() {
  const currentApp = useCurrentApplication();
  const savedUrl = currentApp.mainBranch.deployment?.webDeployment?.url ?? "";
  const [configureOpen, setConfigureOpen] = useState(false);

  if (currentApp.architecture !== "WEB") return null;

  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>Web 部署 URL</PanelTitle>
      </PanelHeader>
      <PanelBody className="space-y-4">
        <p className="text-xs text-text-secondary">
          该应用运行测试用例时访问的前端 URL。更新后可将测试套件指向其他部署环境（例如预发或预览环境）。
        </p>

        <div className="flex items-center gap-3 rounded-lg border border-border-dim bg-surface-base px-4 py-3">
          <GlobeIcon size={16} className="shrink-0 text-text-secondary" />
          <span className="min-w-0 flex-1 truncate font-mono text-sm text-text-secondary">
            {savedUrl === "" ? "未配置 URL" : savedUrl}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setConfigureOpen(true)}
            aria-label="app-settings-web-deployment-url-configure"
          >
            <PencilSimpleIcon size={14} />
            配置
          </Button>
        </div>
      </PanelBody>

      <ConfigureWebDeploymentDialog
        open={configureOpen}
        onOpenChange={setConfigureOpen}
        applicationId={currentApp.id}
        initialUrl={savedUrl}
      />
    </Panel>
  );
}

/**
 * Which repository this application watches. App-scoped, so it belongs here rather than with the GitHub App
 * installation, which is organization-wide - disconnecting that unlinks every repository from every app.
 */
function LinkedRepositoryPanel() {
  const currentApp = useCurrentApplication();
  const { data: repository, isPending } = useApplicationRepositoryFromGitHub(currentApp.id);
  const unlinkRepository = useUnlinkRepository();
  const [changeOpen, setChangeOpen] = useState(false);

  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>关联仓库</PanelTitle>
      </PanelHeader>
      <PanelBody className="space-y-4">
        <p className="text-xs text-text-secondary">
          Autonoma 为此应用监控的仓库，在此仓库中发起的拉取请求将接受评审。
        </p>

        <div className="flex items-center gap-3 rounded-lg border border-border-dim bg-surface-base px-4 py-3">
          <GithubLogoIcon size={16} className="shrink-0 text-text-secondary" />
          {isPending ? (
            <Skeleton className="h-4 min-w-0 flex-1" />
          ) : (
            <span className="min-w-0 flex-1 truncate font-mono text-sm text-text-secondary">
              {repository == null ? "未关联仓库" : repository.fullName}
              {repository != null && (
                <span className="ml-2 text-2xs text-text-secondary">默认分支：{repository.defaultBranch}</span>
              )}
            </span>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setChangeOpen(true)}
            aria-label="app-settings-repository-change"
          >
            <PencilSimpleIcon size={14} />
            {repository == null ? "关联" : "更换"}
          </Button>
          {repository != null && (
            <Button
              variant="ghost"
              size="sm"
              className="gap-1.5 text-text-secondary"
              onClick={() => unlinkRepository.mutate({ applicationId: currentApp.id })}
              disabled={unlinkRepository.isPending}
              aria-label="app-settings-repository-unlink"
            >
              <LinkBreakIcon size={14} />
              {unlinkRepository.isPending ? "解除关联中..." : "解除关联"}
            </Button>
          )}
        </div>
      </PanelBody>

      {/* Mounted only while open: the picker reads the org's whole repository list through a suspense query,
          so mounting it unconditionally would suspend the General page on every load. */}
      {changeOpen && <ChangeRepositoryDialog open onOpenChange={setChangeOpen} applicationId={currentApp.id} />}
    </Panel>
  );
}

function ChangeRepositoryDialog({
  open,
  onOpenChange,
  applicationId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  applicationId: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>关联仓库</DialogTitle>
          <DialogDescription>Autonoma 将评审在此仓库中发起的拉取请求。</DialogDescription>
        </DialogHeader>
        <Suspense fallback={<RepositoryPickerSkeleton />}>
          <RepositoryPicker applicationId={applicationId} onDone={() => onOpenChange(false)} />
        </Suspense>
      </DialogContent>
    </Dialog>
  );
}

function RepositoryPicker({ applicationId, onDone }: { applicationId: string; onDone: () => void }) {
  const { data: repos } = useGithubRepositories();
  const linkRepository = useLinkRepository();
  const [selectedRepoId, setSelectedRepoId] = useState<number>();

  function handleSave() {
    if (selectedRepoId == null) return;
    linkRepository.mutate({ applicationId, githubRepoId: selectedRepoId }, { onSuccess: onDone });
  }

  return (
    <>
      <DialogBody className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="linked-repository">仓库</Label>
          <Select
            value={selectedRepoId != null ? String(selectedRepoId) : ""}
            onValueChange={(value) => {
              const parsed = Number(value);
              if (!Number.isNaN(parsed)) setSelectedRepoId(parsed);
            }}
          >
            <SelectTrigger id="linked-repository" className="w-full">
              <SelectValue placeholder="请选择仓库">
                {repos.find((repo) => repo.id === selectedRepoId)?.fullName}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {repos.map((repo) => {
                const isLinkedToOtherApp = repo.applicationId != null && repo.applicationId !== applicationId;
                return (
                  <SelectItem key={repo.id} value={String(repo.id)} disabled={isLinkedToOtherApp}>
                    {isLinkedToOtherApp
                      ? `${repo.fullName}（已关联到 ${repo.applicationName ?? "其他应用"}）`
                      : repo.fullName}
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        </div>
      </DialogBody>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>取消</DialogClose>
        <Button onClick={handleSave} disabled={selectedRepoId == null || linkRepository.isPending}>
          {linkRepository.isPending ? "保存中..." : "关联仓库"}
        </Button>
      </DialogFooter>
    </>
  );
}

function RepositoryPickerSkeleton() {
  return (
    <DialogBody className="flex flex-col gap-2">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-9 w-full" />
    </DialogBody>
  );
}

function DangerZonePanel() {
  const currentApp = useCurrentApplication();
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  return (
    <>
      <Panel>
        <PanelHeader>
          <PanelTitle>危险操作</PanelTitle>
        </PanelHeader>
        <PanelBody>
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-text-primary">删除应用</p>
              <p className="text-xs text-text-secondary">
                永久移除此应用及其所有数据，此操作无法撤销。
              </p>
            </div>
            <Button variant="destructive" onClick={() => setDeleteDialogOpen(true)}>
              删除
            </Button>
          </div>
        </PanelBody>
      </Panel>
      <DeleteApplicationDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        applicationId={currentApp.id}
        applicationName={currentApp.name}
      />
    </>
  );
}
