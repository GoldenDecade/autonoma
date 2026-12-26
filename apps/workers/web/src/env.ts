import { env as loggerEnv } from "@autonoma/logger/env";
import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";

export const env = createEnv({
    extends: [loggerEnv],
    server: {
        SENTRY_DSN_WORKER_WEB: z.string().optional(),
        WORKER_PERSISTENT: z
            .enum(["true", "false"])
            .optional()
            .transform((value) => value === "true"),
        WORKER_WEB_CONCURRENCY: z.coerce.number().int().positive().default(1),
    },
    runtimeEnv: process.env,
    emptyStringAsUndefined: true,
});
