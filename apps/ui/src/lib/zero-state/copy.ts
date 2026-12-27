import type { ZeroStateStep } from "@autonoma/blacklight";

/** `suiteHealthFooter` imports this, so the sidebar meter and the page panels cannot word the same state twice. */
export const WAITING_FOR_FIRST_PULL_REQUEST = "等待首次拉取请求";

export const ZERO_SURFACES = [
    "main_problems_rail",
    "main_checkpoints",
    "tests_tree",
    "scenarios_endpoint",
    "pr_checkpoints",
] as const;

export type ZeroSurface = (typeof ZERO_SURFACES)[number];

interface ZeroCopy {
    eyebrow?: string;
    title: string;
    description?: string;
    steps?: ZeroStateStep[];
}

interface EmptyCopy {
    title: string;
    description?: string;
}

interface SurfaceCopy {
    /** Nothing has EVER happened here. Names what starts it. */
    zero: ZeroCopy;
    /** It has happened before and there is nothing right now. States the count, asks for nothing. */
    empty: EmptyCopy;
}

/** The two readings of one container live next to each other so they cannot drift apart. */
export const SURFACE_COPY: Record<ZeroSurface, SurfaceCopy> = {
    main_problems_rail: {
        zero: {
            title: "尚未执行过检查。",
            description: "这里会按严重程度从高到低列出智能体在主分支上发现的未解释问题。",
        },
        empty: { title: "暂无未解决问题" },
    },

    main_checkpoints: {
        zero: {
            title: "主分支尚未执行过检查。",
            description:
                "智能体针对某次提交运行后会产生检查点。拉取请求合并到主分支，或在主分支上手动触发运行时，都会生成检查点。",
        },
        empty: {
            title: "主分支暂无检查点。",
            description: "目前的运行均发生在拉取请求分支上，合并后主分支才会记录检查点。",
        },
    },

    tests_tree: {
        // Not activity-gated: a fully set-up application always has tests, so an empty tree means they were
        // deleted rather than never generated. Both readings are therefore about content, not about history.
        zero: {
            title: "该用例集暂无测试用例。",
            description: "规划器会读取代码库并生成用例集。重新运行即可重新生成，也可以新建文件夹手动编写。",
        },
        empty: { title: "该用例集暂无测试用例。" },
    },

    scenarios_endpoint: {
        zero: {
            title: "尚未配置环境工厂端点。",
            description: "测试场景是每次运行所依赖的初始测试数据。Autonoma 通过调用后端的单个端点来发现它们。",
            steps: [
                { label: "在应用中接入 SDK 端点。" },
                { label: "在 Autonoma 中配置端点 URL 与签名密钥。" },
                { label: "Autonoma 会自动发现测试场景，并在每次运行前准备全新数据。" },
            ],
        },
        empty: {
            title: "尚未发现测试场景。",
            description: "Autonoma 会调用你的端点并列出返回的场景。",
        },
    },

    pr_checkpoints: {
        zero: {
            title: "该拉取请求尚无已完成的运行。",
            description: "运行完成后，结论会自动以评论形式发布到该拉取请求。",
        },
        empty: { title: "该检查点未记录任何问题。" },
    },
};

export function surfaceCopy(surface: ZeroSurface, hasEverHappened: boolean): ZeroCopy | EmptyCopy {
    const copy = SURFACE_COPY[surface];
    return hasEverHappened ? copy.empty : copy.zero;
}
