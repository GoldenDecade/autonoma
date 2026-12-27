import { Badge, Button, Panel, PanelBody, PanelHeader, PanelTitle, Separator, Skeleton } from "@autonoma/blacklight";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/ArrowSquareOut";
import { GithubLogoIcon } from "@phosphor-icons/react/GithubLogo";
import { LinkBreakIcon } from "@phosphor-icons/react/LinkBreak";
import { createFileRoute } from "@tanstack/react-router";
import { InstallFailureBanner } from "components/install-failure-banner";
import { RouteErrorState } from "components/route-error-state";
import { manageUrlSchema, singleAccountLimitNote } from "lib/github-install-errors";
import { useActiveOrg } from "lib/query/auth.queries";
import { useDisconnectGithub, useGithubConfig, useGithubInstallation } from "lib/query/github.queries";
import { Suspense, useState } from "react";
import { z } from "zod";
import { OrgScopeNote } from "../-org-scope-note";
import { SettingsScroll } from "../-settings-scroll";

export const Route = createFileRoute("/_blacklight/_app-shell/app/$appSlug/settings/github/")({
  // The install callback returns here with these when an install could not be completed. Without
  // them the page drops every install error on the floor: the user lands on an unchanged settings
  // page with no indication anything went wrong.
  validateSearch: z.object({
    error: z.string().optional(),
    account: z.string().optional(),
    attempted: z.string().optional(),
    // Validated, not a bare string: it is rendered as an href, and the query string is public.
    manageUrl: manageUrlSchema,
  }),
  errorComponent: ({ reset }) => (
    <RouteErrorState message="无法加载 GitHub App 安装信息。" reset={reset} />
  ),
  component: GitHubSettingsPage,
});

/**
 * The GitHub App installation, which is organization-wide: disconnecting it unlinks every repository from
 * every application. Which repository a single application watches is application configuration and lives in
 * that application's General settings instead.
 */
function GitHubSettingsPage() {
  const { error, account, attempted, manageUrl } = Route.useSearch();

  return (
    <SettingsScroll className="flex flex-col gap-4">
      <OrgScopeNote>GitHub App 只需安装一次。</OrgScopeNote>
      {error != null && (
        <InstallFailureBanner error={error} account={account} attempted={attempted} manageUrl={manageUrl} />
      )}
      <Suspense fallback={<GitHubSettingsSkeleton />}>
        <GitHubSettingsContent />
      </Suspense>
    </SettingsScroll>
  );
}

function GitHubSettingsSkeleton() {
  return (
    <Panel>
      <PanelHeader>
        <Skeleton className="h-5 w-40" />
      </PanelHeader>
      <PanelBody className="space-y-4">
        <Skeleton className="h-4 w-64" />
        <Skeleton className="h-10 w-48" />
      </PanelBody>
    </Panel>
  );
}

function GitHubSettingsContent() {
  const { data: installation } = useGithubInstallation();

  if (installation == null) return <NotConnectedPanel />;

  return (
    <InstallationPanel
      accountLogin={installation.accountLogin}
      status={installation.status}
      settingsUrl={installation.settingsUrl}
    />
  );
}

function NotConnectedPanel() {
  const { appSlug } = Route.useParams();
  // GitHub sends the installer back here afterwards, so the path has to name the application whose settings
  // they were in - this destination no longer has a slug-free address to fall back on.
  const { data } = useGithubConfig(`/app/${appSlug}/settings/github`);

  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>GitHub 集成</PanelTitle>
      </PanelHeader>
      <PanelBody className="space-y-4">
        <p className="text-xs text-text-secondary">
          连接 GitHub App，以便 Autonoma 读取拉取请求并回写评审结果。
        </p>
        <Button
          variant="accent"
          className="gap-2"
          onClick={() => {
            if (data.installUrl != null) window.location.href = data.installUrl;
          }}
          disabled={data.installUrl == null}
        >
          <GithubLogoIcon size={16} weight="bold" />
          安装 GitHub App
        </Button>
      </PanelBody>
    </Panel>
  );
}

function InstallationPanel({
  accountLogin,
  status,
  settingsUrl,
}: {
  accountLogin: string;
  status: string;
  settingsUrl: string;
}) {
  const disconnect = useDisconnectGithub();
  const [confirming, setConfirming] = useState(false);
  // The demo shows a real org's installation; its GitHub settings page is not ours
  // to send visitors to, so drop the outbound "Manage on GitHub" link in demo mode.
  const isDemo = useActiveOrg().data?.isDemo === true;
  // Shared with the failure copy and gated on the same flag, so lifting the one-account limit does
  // not leave this paragraph behind asserting something that is no longer true.
  const limitNote = singleAccountLimitNote(accountLogin);

  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>GitHub App</PanelTitle>
      </PanelHeader>
      <PanelBody className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <GithubLogoIcon size={20} weight="duotone" className="text-text-secondary" />
            <div>
              <p className="text-sm font-medium text-text-primary">{accountLogin}</p>
              <p className="font-mono text-2xs text-text-secondary">GitHub App 安装</p>
            </div>
          </div>
          <Badge variant={status === "active" ? "success" : "destructive"}>{status === "active" ? "正常" : status}</Badge>
        </div>

        {limitNote != null && <p className="text-xs text-text-secondary">{limitNote}</p>}

        <Separator />

        {confirming ? (
          <div className="flex items-center gap-3">
            <p className="text-xs text-status-critical">
              此操作将断开当前组织与 GitHub App 的连接，并解除所有应用与仓库的关联。若只需更换单个应用的仓库，请前往该应用的“常规”设置。确定要继续吗？
            </p>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => disconnect.mutate(undefined, { onSuccess: () => setConfirming(false) })}
              disabled={disconnect.isPending}
            >
              {disconnect.isPending ? "正在断开..." : "确认"}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
              取消
            </Button>
          </div>
        ) : (
          <div className="flex items-center gap-3">
            {!isDemo && (
              <a
                href={settingsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded px-3 py-1.5 text-xs text-text-secondary transition-colors hover:bg-surface-raised hover:text-text-primary"
              >
                <ArrowSquareOutIcon size={14} />
                在 GitHub 上管理
              </a>
            )}
            <Button variant="ghost" size="sm" className="gap-2 text-text-secondary" onClick={() => setConfirming(true)}>
              <LinkBreakIcon size={14} />
              断开连接
            </Button>
          </div>
        )}
      </PanelBody>
    </Panel>
  );
}
