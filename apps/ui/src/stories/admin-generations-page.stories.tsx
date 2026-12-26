import type { Meta, StoryObj } from "@storybook/react-vite";
import { appShellHandlers } from "lib/storybook/base-fixtures";
import { dashboardFixtures } from "lib/storybook/dashboard-fixtures";
import { PageStory } from "lib/storybook/page-story";
import type { RouterOutputs } from "lib/trpc";

const generations: RouterOutputs["generations"]["list"] = [
  {
    id: "cmg7k2p9a0001qz8h3f7bd2e1",
    shortId: "cmg7k2p9",
    testCaseId: "tc_checkout_card",
    testName: "Checkout with a saved card",
    tags: ["checkout", "critical"],
    stepCount: 14,
    status: "success",
    createdAt: new Date("2026-01-07T15:42:00.000Z"),
    updatedAt: new Date("2026-01-07T15:43:12.000Z"),
    durationMs: 72_000,
  },
  {
    id: "cmg7n4t1c0002qz8h9v3xk1r7",
    shortId: "cmg7n4t1",
    testCaseId: "tc_cart_remove",
    testName: "Remove an item from the cart",
    tags: ["cart"],
    stepCount: 9,
    status: "failed",
    createdAt: new Date("2026-01-07T15:05:00.000Z"),
    updatedAt: new Date("2026-01-07T15:05:45.000Z"),
    durationMs: 45_000,
  },
  {
    id: "cmg7q8w5e0003qz8h2b6mn0f4",
    shortId: "cmg7q8w5",
    testCaseId: "tc_auth_expired",
    testName: "Sign in with an expired password",
    tags: ["auth"],
    stepCount: 6,
    status: "running",
    createdAt: new Date("2026-01-07T14:58:00.000Z"),
    updatedAt: new Date("2026-01-07T14:58:20.000Z"),
    durationMs: undefined,
  },
];

/** The staff-only list of every run for an application: read-only, one row per run, no row actions. */
const meta = {
  title: "Pages/AdminGenerations",
  component: PageStory,
  parameters: {
    pageStory: true,
    layout: "fullscreen",
    msw: {
      handlers: appShellHandlers({ ...dashboardFixtures, generations: { list: generations } }, { role: "admin" }),
    },
  },
} satisfies Meta<typeof PageStory>;

export default meta;
type Story = StoryObj<typeof meta>;

export const List: Story = {
  args: { path: "/app/acme-web/admin/generations" },
};
