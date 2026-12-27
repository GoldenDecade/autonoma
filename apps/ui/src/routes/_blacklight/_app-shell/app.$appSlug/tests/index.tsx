import { FlaskIcon } from "@phosphor-icons/react/Flask";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_blacklight/_app-shell/app/$appSlug/tests/")({
  component: TestsIndexPage,
});

function TestsIndexPage() {
  return (
    <div className="flex h-full min-h-[520px] flex-col items-center justify-center gap-4 p-10 text-center">
      <FlaskIcon size={44} className="text-border-highlight" />
      <p className="font-mono text-2xs font-semibold uppercase tracking-widest text-text-secondary">未选择用例</p>
      <p className="max-w-sm text-sm leading-relaxed text-text-secondary">
        从左侧列表选择一个测试用例以查看其测试计划，以及该分支上的最新运行记录与关联的拉取请求。
      </p>
    </div>
  );
}
