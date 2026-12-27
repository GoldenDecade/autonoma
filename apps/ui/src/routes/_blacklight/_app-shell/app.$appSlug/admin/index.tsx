import { LightningIcon } from "@phosphor-icons/react/Lightning";
import { createFileRoute } from "@tanstack/react-router";
import { AppLink } from "../../-app-link";
import { useCurrentApplication } from "../../-use-current-application";

export const Route = createFileRoute("/_blacklight/_app-shell/app/$appSlug/admin/")({
  component: AppAdminPage,
});

function AppAdminPage() {
  const app = useCurrentApplication();

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-2xl font-medium tracking-tight text-text-primary">应用管理</h1>
        <p className="mt-1 font-mono text-xs text-text-secondary">
          {app.name} 的内部工具。临时入口，后续将迁移至常规界面对应视图。
        </p>
      </header>

      <div className="grid gap-4 sm:grid-cols-2">
        <AdminCard
          to="/app/$appSlug/admin/generations"
          icon={<LightningIcon size={18} className="text-text-secondary" />}
          title="生成记录"
          description="查看此应用的全部测试生成记录。"
        />
      </div>
    </div>
  );
}

interface AdminCardProps {
  to: "/app/$appSlug/admin/generations";
  icon: React.ReactNode;
  title: string;
  description: string;
}

function AdminCard({ to, icon, title, description }: AdminCardProps) {
  return (
    <AppLink
      to={to}
      className="flex flex-col gap-2 border border-border-dim bg-surface-base p-4 transition-colors hover:bg-surface-raised"
    >
      <div className="flex items-center gap-2">
        {icon}
        <span className="text-sm font-medium text-text-primary">{title}</span>
      </div>
      <span className="text-xs text-text-secondary">{description}</span>
    </AppLink>
  );
}
