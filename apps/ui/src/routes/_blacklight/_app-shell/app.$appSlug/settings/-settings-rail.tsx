import { cn } from "@autonoma/blacklight";
import { BroadcastIcon } from "@phosphor-icons/react/Broadcast";
import { BrowsersIcon } from "@phosphor-icons/react/Browsers";
import { CreditCardIcon } from "@phosphor-icons/react/CreditCard";
import { GearSixIcon } from "@phosphor-icons/react/GearSix";
import { GithubLogoIcon } from "@phosphor-icons/react/GithubLogo";
import { KeyIcon } from "@phosphor-icons/react/Key";
import type { Icon } from "@phosphor-icons/react/lib";
import { LightningIcon } from "@phosphor-icons/react/Lightning";
import { UsersThreeIcon } from "@phosphor-icons/react/UsersThree";
import { Link } from "@tanstack/react-router";
import { useActiveOrg } from "lib/query/auth.queries";

type SettingsEntryId = "general" | "triggers" | "scenarios" | "previews" | "billing" | "api-keys" | "github" | "users";

/**
 * Entries carry a description, not just a label, because the failure this rail replaces was people not
 * knowing what a destination was from its name alone - a tab bar can only ever show the word.
 *
 * The groups are load-bearing rather than decorative. Billing, API keys and the GitHub App are
 * organization state reached from an application's URL, so without a heading saying so, changing them from
 * one application and having it apply to all of them is invisible - which is the exact complaint that put
 * them on this list.
 */
const APPLICATION_ENTRIES = [
  {
    id: "general",
    label: "常规",
    description: "当前应用的基本信息与 Agent 测试方式",
    icon: GearSixIcon,
    to: "/app/$appSlug/settings",
    exact: true,
  },
  {
    id: "triggers",
    label: "触发条件",
    description: "何时启动运行",
    icon: LightningIcon,
    to: "/app/$appSlug/settings/triggers",
    exact: false,
  },
  {
    id: "scenarios",
    label: "测试场景与 SDK",
    description: "Autonoma 获取测试数据的端点",
    icon: BroadcastIcon,
    to: "/app/$appSlug/settings/scenarios",
    exact: false,
  },
  {
    id: "previews",
    label: "预览环境",
    description: "预览环境的构建方式",
    icon: BrowsersIcon,
    to: "/app/$appSlug/settings/previews",
    exact: false,
  },
] as const satisfies readonly SettingsEntry[];

const ORGANIZATION_ENTRIES = [
  {
    id: "users",
    label: "成员",
    description: "谁可以查看和修改这些应用",
    icon: UsersThreeIcon,
    to: "/app/$appSlug/settings/users",
    exact: false,
  },
  {
    id: "billing",
    label: "账单",
    description: "额度、套餐与充值",
    icon: CreditCardIcon,
    to: "/app/$appSlug/settings/billing",
    exact: false,
  },
  {
    id: "api-keys",
    label: "API 密钥",
    description: "用于验证 CLI 和 API",
    icon: KeyIcon,
    to: "/app/$appSlug/settings/api-keys",
    exact: false,
  },
  {
    id: "github",
    label: "GitHub App",
    description: "所有仓库共用的安装配置",
    icon: GithubLogoIcon,
    to: "/app/$appSlug/settings/github",
    exact: false,
  },
] as const satisfies readonly SettingsEntry[];

interface SettingsEntry {
  id: SettingsEntryId;
  label: string;
  description: string;
  icon: Icon;
  to: string;
  exact: boolean;
}

/** Entries hidden unless the org is in the merge-gate program. */
const MERGE_GATE_ENTRY_IDS: ReadonlySet<SettingsEntryId> = new Set(["triggers"]);

interface SettingsVisibility {
  mergeGateEnabled: boolean;
}

/**
 * Normalizes `auth.activeOrg` into the flags the predicate needs, so the rail and each gated
 * destination's loader cannot disagree about what an absent org means (it means "hide").
 */
export function toSettingsVisibility(activeOrg: { mergeGateEnabled: boolean } | undefined): SettingsVisibility {
  return { mergeGateEnabled: activeOrg?.mergeGateEnabled ?? false };
}

export function isSettingsEntryVisible(id: SettingsEntryId, { mergeGateEnabled }: SettingsVisibility): boolean {
  if (MERGE_GATE_ENTRY_IDS.has(id)) return mergeGateEnabled;
  return true;
}

export function SettingsRail({ appSlug }: { appSlug: string }) {
  const { data: activeOrg } = useActiveOrg();
  const visibility = toSettingsVisibility(activeOrg);

  return (
    <nav aria-label="设置分区" className="flex shrink-0 flex-col gap-5 lg:w-56 lg:min-h-0 lg:overflow-y-auto">
      <RailGroup label="当前应用">
        {APPLICATION_ENTRIES.filter((entry) => isSettingsEntryVisible(entry.id, visibility)).map((entry) => (
          <RailItem key={entry.id} entry={entry} appSlug={appSlug} />
        ))}
      </RailGroup>

      <RailGroup label="组织设置">
        {ORGANIZATION_ENTRIES.filter((entry) => isSettingsEntryVisible(entry.id, visibility)).map((entry) => (
          <RailItem key={entry.id} entry={entry} appSlug={appSlug} />
        ))}
      </RailGroup>
    </nav>
  );
}

function RailGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="px-3 font-mono text-3xs uppercase tracking-widest text-text-secondary">{label}</p>
      {children}
    </div>
  );
}

function RailItem({ entry, appSlug }: { entry: SettingsEntry; appSlug: string }) {
  return (
    <Link
      to={entry.to}
      params={{ appSlug }}
      activeOptions={{ exact: entry.exact }}
      className="group flex flex-col gap-0.5 border-l-2 px-3 py-2 transition-colors"
      activeProps={{ className: "border-primary bg-surface-raised" }}
      inactiveProps={{ className: "border-transparent hover:bg-surface-raised/50" }}
    >
      {({ isActive }) => (
        <>
          <span
            className={cn(
              "flex items-center gap-2 text-sm font-medium",
              isActive ? "text-text-primary" : "text-text-secondary group-hover:text-text-primary",
            )}
          >
            <entry.icon size={15} weight={isActive ? "fill" : "regular"} />
            {entry.label}
          </span>
          <span className="pl-[23px] text-2xs text-text-secondary">{entry.description}</span>
        </>
      )}
    </Link>
  );
}
