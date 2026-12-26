import { beforeAll, describe, expect, test } from "vitest";
import type { S3Storage as S3StorageClass } from "../src/providers/s3-storage";

let S3Storage: typeof S3StorageClass;

beforeAll(async () => {
    process.env.TESTING = "true";
    const mod = await import("../src/providers/s3-storage");
    S3Storage = mod.S3Storage;
});

describe("S3Storage dual-endpoint presigning", () => {
    test("signs URLs with publicEndpoint host in path-style when endpoint is internal loopback", async () => {
        const storage = new S3Storage({
            bucket: "autonoma-artifacts",
            region: "us-east-1",
            accessKeyId: "test-access-key",
            secretAccessKey: "test-secret-key",
            endpoint: "http://127.0.0.1:9000",
            publicEndpoint: "https://s3.example.com",
        });

        const signedUrl = await storage.getSignedUrl("runs/gen-1/screenshot.png", 3600, "image/png");
        const parsed = new URL(signedUrl);

        expect(parsed.origin).toBe("https://s3.example.com");
        expect(parsed.pathname).toBe("/autonoma-artifacts/runs/gen-1/screenshot.png");
        expect(parsed.searchParams.get("X-Amz-Algorithm")).toBe("AWS4-HMAC-SHA256");
        expect(parsed.searchParams.get("X-Amz-SignedHeaders")).toContain("host");
        expect(parsed.searchParams.get("response-content-type")).toBe("image/png");
    });

    test("falls back to endpoint host when publicEndpoint is omitted", async () => {
        const storage = new S3Storage({
            bucket: "autonoma-artifacts",
            region: "us-east-1",
            accessKeyId: "test-access-key",
            secretAccessKey: "test-secret-key",
            endpoint: "http://127.0.0.1:9000",
        });

        const signedUrl = await storage.getSignedUrl("s3://autonoma-artifacts/runs/gen-2/video.mp4", 600);
        const parsed = new URL(signedUrl);

        expect(parsed.origin).toBe("http://127.0.0.1:9000");
        expect(parsed.pathname).toBe("/autonoma-artifacts/runs/gen-2/video.mp4");
    });
});
