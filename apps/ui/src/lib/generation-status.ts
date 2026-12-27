import type { RouterOutputs } from "lib/trpc";

export type Generation = RouterOutputs["generations"]["list"][number];

export function toGenerationBadgeVariant(status: Generation["status"]) {
    switch (status) {
        case "success":
            return "success" as const;
        case "failed":
            return "critical" as const;
        case "running":
            return "status-running" as const;
        case "queued":
            return "status-pending" as const;
        case "pending":
            return "status-pending" as const;
    }
}

export function toGenerationStatusLabel(status: Generation["status"]) {
    switch (status) {
        case "success":
            return "通过";
        case "failed":
            return "失败";
        case "running":
            return "运行中";
        case "queued":
            return "排队中";
        case "pending":
            return "等待中";
    }
}
