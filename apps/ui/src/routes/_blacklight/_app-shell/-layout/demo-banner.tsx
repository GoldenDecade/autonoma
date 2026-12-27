import { EyeIcon } from "@phosphor-icons/react/Eye";
import { DemoReturnButton } from "components/demo-return-button";
import { useShellActiveOrg } from "lib/query/app-shell.queries";
import { DemoSignupButton } from "./demo-signup-button";
import { DemoVercelInstallButton } from "./demo-vercel-install-button";

/**
 * Persistent bar shown across every in-app page while the active org is the read-only
 * demo. Renders nothing otherwise, so it is safe to mount unconditionally. `isDemo` is
 * computed server-side on `auth.activeOrg` (the client never learns the demo org id).
 */
export function DemoBanner() {
  const { data: activeOrg } = useShellActiveOrg();
  if (activeOrg?.isDemo !== true) return null;

  return (
    <div className="relative z-20 flex shrink-0 items-center justify-center gap-3 border-b border-primary/30 bg-primary/10 px-6 py-2">
      <EyeIcon size={14} className="text-primary" weight="fill" />
      <span className="font-mono text-2xs text-text-primary">你正在浏览 Autonoma 的在线只读演示环境。</span>
      {activeOrg.canReturnToAccount ? (
        <DemoReturnButton />
      ) : activeOrg.vercelMarketplaceEntry ? (
        <DemoVercelInstallButton />
      ) : (
        <DemoSignupButton label="注册并创建你的应用" />
      )}
    </div>
  );
}
