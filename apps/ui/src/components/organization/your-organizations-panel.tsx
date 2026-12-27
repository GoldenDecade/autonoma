import {
  Badge,
  Button,
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogBody,
  Panel,
  PanelBody,
  PanelHeader,
  PanelTitle,
  Skeleton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@autonoma/blacklight";
import { Input, Label } from "@autonoma/blacklight";
import type { MyOrganization } from "@autonoma/types";
import {
  useLeaveOrganization,
  useMyOrganizations,
  useRenameOrganization,
  useSwitchOrganization,
} from "lib/query/organization.queries";
import { useState } from "react";

/** Why leaving is refused, in the words the person reading it needs. */
const LEAVE_BLOCKED_COPY: Record<NonNullable<MyOrganization["leaveBlockedReason"]>, string> = {
  "last-organization": "这是你唯一的组织，请先加入其他组织后再退出。",
  "last-member": "你是该组织最后一名成员。请先邀请其他人，以免无人能够访问其应用。",
};

/**
 * The organizations this account belongs to, with the one the session is acting as marked. Sits
 * beside the members list because both answer "who can reach what" - one for this organization, one
 * for this account.
 */
export function YourOrganizationsPanel() {
  const { data: organizations } = useMyOrganizations();

  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>我的组织</PanelTitle>
      </PanelHeader>
      <PanelBody>
        <p className="mb-4 text-xs text-text-secondary">
          系统会记住你最近切换的组织，下次登录时自动进入。
        </p>
        <div className="divide-y divide-border-dim">
          {organizations.map((organization) => (
            <OrganizationRow key={organization.id} organization={organization} />
          ))}
        </div>
      </PanelBody>
    </Panel>
  );
}

export function YourOrganizationsPanelSkeleton() {
  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>我的组织</PanelTitle>
      </PanelHeader>
      <PanelBody>
        <div className="flex flex-col gap-3">
          {Array.from({ length: 2 }, (_, index) => (
            <Skeleton key={index} className="h-11 w-full" />
          ))}
        </div>
      </PanelBody>
    </Panel>
  );
}

function OrganizationRow({ organization }: { organization: MyOrganization }) {
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const switchOrganization = useSwitchOrganization();
  const blockedReason = organization.leaveBlockedReason;

  return (
    <div className="flex items-center justify-between gap-3 px-1 py-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="flex items-center gap-2 truncate text-sm font-medium text-text-primary">
          {organization.name}
          {organization.isActive && <Badge variant="outline">当前</Badge>}
        </span>
        <div className="flex items-center gap-3 font-mono text-3xs text-text-secondary">
          <span>{organization.memberCount} 名成员</span>
          <span>{organization.applicationCount} 个应用</span>
          <span>加入于 {new Date(organization.joinedAt).toLocaleDateString("zh-CN")}</span>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {organization.isActive && (
          <Button variant="outline" size="sm" onClick={() => setRenameOpen(true)}>
            重命名
          </Button>
        )}
        {!organization.isActive && (
          <Button
            variant="outline"
            size="sm"
            disabled={switchOrganization.isPending}
            onClick={() => switchOrganization.mutate({ organizationId: organization.id })}
          >
            切换至此
          </Button>
        )}
        <LeaveButton blockedReason={blockedReason} onClick={() => setLeaveOpen(true)} />
      </div>

      <RenameOrganizationDialog
        open={renameOpen}
        onOpenChange={setRenameOpen}
        organizationId={organization.id}
        currentName={organization.name}
      />

      <LeaveOrganizationDialog
        open={leaveOpen}
        onOpenChange={setLeaveOpen}
        organizationId={organization.id}
        organizationName={organization.name}
        applicationCount={organization.applicationCount}
      />
    </div>
  );
}

/**
 * Disabled rather than hidden when leaving is refused, with the reason on hover - the question
 * "why can't I leave this one?" is the whole reason the server distinguishes the two cases.
 */
function LeaveButton({
  blockedReason,
  onClick,
}: {
  blockedReason: MyOrganization["leaveBlockedReason"];
  onClick: () => void;
}) {
  if (blockedReason == null) {
    return (
      <Button variant="ghost" size="sm" onClick={onClick}>
        退出
      </Button>
    );
  }

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button variant="ghost" size="sm" disabled>
            退出
          </Button>
        }
      />
      <TooltipContent side="left">{LEAVE_BLOCKED_COPY[blockedReason]}</TooltipContent>
    </Tooltip>
  );
}

function LeaveOrganizationDialog({
  open,
  onOpenChange,
  organizationId,
  organizationName,
  applicationCount,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  organizationName: string;
  applicationCount: number;
}) {
  const leaveOrganization = useLeaveOrganization();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>退出「{organizationName}」？</DialogTitle>
          <DialogDescription>
            你将失去其 {applicationCount} 个应用的访问权限，其他成员不受影响且仍可重新邀请你加入。
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>取消</DialogClose>
          <Button
            variant="destructive"
            disabled={leaveOrganization.isPending}
            onClick={() => leaveOrganization.mutate({ organizationId }, { onSuccess: () => onOpenChange(false) })}
          >
            {leaveOrganization.isPending ? "退出中..." : "退出"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RenameOrganizationDialog({
  open,
  onOpenChange,
  organizationId,
  currentName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  currentName: string;
}) {
  const [name, setName] = useState(currentName);
  const renameOrganization = useRenameOrganization();
  const trimmed = name.trim();

  function submit() {
    if (trimmed.length === 0) return;
    renameOrganization.mutate({ organizationId, name: trimmed }, { onSuccess: () => onOpenChange(false) });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>重命名组织</DialogTitle>
          <DialogDescription>该名称会展示给组织内的所有成员。</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <div className="flex flex-col gap-2">
            <Label htmlFor="org-name" className="font-mono text-2xs uppercase tracking-widest text-text-secondary">
              名称
            </Label>
            <Input
              id="org-name"
              value={name}
              placeholder="例如：微境健康"
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") submit();
              }}
            />
          </div>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>取消</DialogClose>
          <Button onClick={submit} disabled={trimmed.length === 0 || renameOrganization.isPending}>
            {renameOrganization.isPending ? "保存中..." : "保存"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
