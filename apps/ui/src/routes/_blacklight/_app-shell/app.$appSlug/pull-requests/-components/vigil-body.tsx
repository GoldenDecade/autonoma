import { AgentCube, Button, ReviewPipeline } from "@autonoma/blacklight";
import type { ApplicationActivity } from "@autonoma/types";
import { FlaskIcon } from "@phosphor-icons/react/Flask";
import { UsersThreeIcon } from "@phosphor-icons/react/UsersThree";
import { useApplicationRepositoryFromGitHub } from "lib/query/github.queries";
import { AppLink } from "routes/_blacklight/_app-shell/-app-link";
import { useCurrentApplication } from "routes/_blacklight/_app-shell/-use-current-application";

/** Before this, the elapsed time is not worth stating - setup finished moments ago. */
const AGE_NOTE_AFTER_DAYS = 2;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** The pull-request list's body for an application that is set up and has never had a pull request. */
export function VigilBody({ activity }: { activity: ApplicationActivity }) {
  const app = useCurrentApplication();
  const repositoryQuery = useApplicationRepositoryFromGitHub(app.id);
  const repository = repositoryQuery.data?.fullName;
  const days = activity.liveSince != null ? Math.floor((Date.now() - activity.liveSince.getTime()) / MS_PER_DAY) : 0;

  return (
    <div className="flex items-start gap-4 px-4 py-6">
      <AgentCube state="idle" size={34} className="mt-0.5 shrink-0" />

      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-col gap-1">
          <span className="font-mono text-4xs font-semibold uppercase tracking-widest text-primary-ink">
            已就绪 · 等待首次运行
          </span>
          <h3 className="text-base font-semibold text-text-primary">尚未运行。</h3>
          <p className="max-w-xl text-sm leading-relaxed text-text-secondary">
            在 {repository ?? "此仓库"} 上新开拉取请求后将自动开始评审。
            {days >= AGE_NOTE_AFTER_DAYS && ` 已连续 ${days} 天无运行记录。`}
          </p>
        </div>

        <ReviewPipeline />

        <p className="font-mono text-3xs text-text-secondary">{caveatFor(activity.previewMode)}</p>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button variant="outline" size="sm" render={<AppLink to="/app/$appSlug/tests" />}>
            <FlaskIcon size={14} />
            查看用例集
          </Button>
          <Button variant="outline" size="sm" render={<AppLink to="/app/$appSlug/settings/users" />}>
            <UsersThreeIcon size={14} />
            邀请团队成员
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * The previewkit wording covers both draft policies rather than reading `previewkitBuildDraft`, which is API-only
 * today and not worth exposing for a single clause.
 */
function caveatFor(previewMode: ApplicationActivity["previewMode"]): string {
  if (previewMode === "existing_deploys") {
    return "预览环境由您的流水线上报，Autonoma 不负责构建。";
  }
  return "除非组织开启选项，否则默认跳过草稿拉取请求。";
}
