import {
  Button,
  Checkbox,
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Panel,
  PanelBody,
  PanelHeader,
  PanelTitle,
  Skeleton,
} from "@autonoma/blacklight";
import { ClipboardTextIcon } from "@phosphor-icons/react/ClipboardText";
import { EnvelopeIcon } from "@phosphor-icons/react/Envelope";
import { UserMinusIcon } from "@phosphor-icons/react/UserMinus";
import { UserPlusIcon } from "@phosphor-icons/react/UserPlus";
import { WarningCircleIcon } from "@phosphor-icons/react/WarningCircle";
import { describeLastUse } from "components/api-keys/describe-last-use";
import { useMemberApiKeys } from "lib/query/api-keys.queries";
import {
  useInviteMember,
  useOrganizationInvitations,
  useOrganizationMembers,
  useRemoveMember,
  useRevokeInvitation,
} from "lib/query/organization.queries";
import { Suspense, useState } from "react";

/**
 * Members and pending invitations for the active organization.
 *
 * Shown for every organization. Inviting an address that would auto-join by email domain anyway is
 * refused by the server with an error saying so - which is better than hiding the page, since the
 * page is also where `Leave` lives.
 */
export function MembersPanel() {
  const [inviteOpen, setInviteOpen] = useState(false);

  return (
    <div className="space-y-4">
      <Panel>
        <PanelHeader className="flex items-center justify-between">
          <PanelTitle>成员</PanelTitle>
          <Button variant="accent" className="gap-1.5" onClick={() => setInviteOpen(true)}>
            <UserPlusIcon size={14} weight="bold" />
            邀请成员
          </Button>
        </PanelHeader>
        <PanelBody>
          <p className="mb-4 text-xs text-text-secondary">
            这里的成员均可查看并修改本组织下的全部应用。
          </p>
          <Suspense fallback={<MembersListSkeleton />}>
            <MembersList />
          </Suspense>
        </PanelBody>
      </Panel>

      <Suspense fallback={null}>
        <PendingInvitationsPanel />
      </Suspense>

      <InviteMemberDialog open={inviteOpen} onOpenChange={setInviteOpen} />
    </div>
  );
}

function MembersList() {
  const { data: members } = useOrganizationMembers();

  return (
    <div className="divide-y divide-border-dim">
      {members.map((member) => (
        <MemberRow key={member.userId} member={member} canRemove={members.length > 1} />
      ))}
    </div>
  );
}

function MembersListSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      {Array.from({ length: 2 }, (_, index) => (
        <Skeleton key={index} className="h-11 w-full" />
      ))}
    </div>
  );
}

interface MemberRowProps {
  member: {
    userId: string;
    name: string;
    email: string;
    joinedAt: Date;
    isSelf: boolean;
  };
  canRemove: boolean;
}

function MemberRow({ member, canRemove }: MemberRowProps) {
  const [removeOpen, setRemoveOpen] = useState(false);
  const displayName = member.name.length > 0 ? member.name : member.email;

  return (
    <div className="flex items-center justify-between px-1 py-3">
      <div className="flex flex-col gap-0.5">
        <span className="text-sm font-medium text-text-primary">
          {displayName}
          {member.isSelf && <span className="ml-2 font-mono text-3xs text-text-secondary">我</span>}
        </span>
        <div className="flex items-center gap-3 font-mono text-3xs text-text-secondary">
          <span>{member.email}</span>
          <span>加入于 {new Date(member.joinedAt).toLocaleDateString("zh-CN")}</span>
        </div>
      </div>
      {/* Nobody can remove themselves - leaving would strand an org that may hold the only copy
          of its applications, and the server refuses it too. */}
      {!member.isSelf && canRemove && (
        <button
          type="button"
          onClick={() => setRemoveOpen(true)}
          className="text-text-secondary transition-colors hover:text-status-critical"
          aria-label={`移除 ${displayName}`}
        >
          <UserMinusIcon size={16} />
        </button>
      )}
      <RemoveMemberDialog
        open={removeOpen}
        onOpenChange={setRemoveOpen}
        userId={member.userId}
        displayName={displayName}
      />
    </div>
  );
}

/**
 * Removing a member, plus the one decision that removal cannot make on the member's behalf: which
 * of their API keys to delete with them.
 *
 * Nothing is selected by default. A key authorizes on its organization rather than on its
 * creator's membership, so it is routinely the credential in the organization's own CI - deleting
 * it silently would break a pipeline that has nothing to do with the person leaving. Each row
 * carries when it was last used, which is what separates a live key from a forgotten one, and
 * anything left behind is flagged as orphaned on the API keys screen rather than disappearing
 * from view.
 */
function RemoveMemberDialog({
  open,
  onOpenChange,
  userId,
  displayName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string;
  displayName: string;
}) {
  const removeMember = useRemoveMember();
  const [selectedKeyIds, setSelectedKeyIds] = useState<string[]>([]);

  function handleOpenChange(next: boolean) {
    // Reopening the dialog starts from nothing selected, matching the default.
    if (!next) setSelectedKeyIds([]);
    onOpenChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogBackdrop />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>移除成员</DialogTitle>
          <DialogDescription>
            <strong>{displayName}</strong> 将失去本组织下全部应用的访问权限。其 Autonoma 账号会保留，日后仍可重新邀请加入。
          </DialogDescription>
        </DialogHeader>
        {/* Mounted only while open: the members list renders one of these per row, and the key
            list suspends. */}
        {open && (
          <DialogBody>
            <Suspense fallback={<MemberApiKeysSkeleton />}>
              <MemberApiKeysChoice
                userId={userId}
                displayName={displayName}
                selectedKeyIds={selectedKeyIds}
                onSelectionChange={setSelectedKeyIds}
              />
            </Suspense>
          </DialogBody>
        )}
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>取消</DialogClose>
          <Button
            variant="destructive"
            disabled={removeMember.isPending}
            onClick={() =>
              removeMember.mutate({ userId, apiKeyIds: selectedKeyIds }, { onSuccess: () => handleOpenChange(false) })
            }
          >
            {removeMember.isPending ? "移除中..." : describeRemoveAction(selectedKeyIds.length)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Names what the button is about to do, so deleting credentials is never an unlabelled side effect. */
function describeRemoveAction(selectedCount: number): string {
  if (selectedCount === 0) return "移除";
  return `移除并删除 ${selectedCount} 个密钥`;
}

function MemberApiKeysChoice({
  userId,
  displayName,
  selectedKeyIds,
  onSelectionChange,
}: {
  userId: string;
  displayName: string;
  selectedKeyIds: string[];
  onSelectionChange: (keyIds: string[]) => void;
}) {
  const { data: keys } = useMemberApiKeys(userId);

  if (keys.length === 0) return null;

  const allSelected = selectedKeyIds.length === keys.length;

  function toggle(keyId: string, checked: boolean) {
    onSelectionChange(checked ? [...selectedKeyIds, keyId] : selectedKeyIds.filter((id) => id !== keyId));
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start gap-2.5 border-l-2 border-status-warn bg-status-warn/10 px-3 py-2.5">
        <WarningCircleIcon size={15} className="mt-0.5 shrink-0 text-status-warn" />
        <p className="text-xs text-text-primary">
          <strong>{displayName}</strong> 在本组织创建了 {keys.length} 个 API 密钥。移除成员后这些密钥仍会继续生效（例如 CI 流水线中的调用不会中断）。请仅勾选仅由 {displayName} 个人使用的密钥予以删除。
        </p>
      </div>

      <div className="flex items-center justify-between">
        <span className="font-mono text-2xs uppercase tracking-widest text-text-secondary">删除密钥</span>
        <Button variant="ghost" size="sm" onClick={() => onSelectionChange(allSelected ? [] : keys.map((k) => k.id))}>
          {allSelected ? "全部取消" : "全选"}
        </Button>
      </div>

      <div className="divide-y divide-border-dim border border-border-dim">
        {keys.map((key) => (
          <Label key={key.id} className="flex cursor-pointer items-center gap-3 px-3 py-2.5">
            <Checkbox
              checked={selectedKeyIds.includes(key.id)}
              onCheckedChange={(checked) => toggle(key.id, checked)}
            />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="truncate text-sm font-medium text-text-primary">{key.name ?? "未命名密钥"}</span>
              <span className="flex items-center gap-3 font-mono text-3xs text-text-secondary">
                <span>{key.start}...</span>
                <span>{describeLastUse(key.lastRequest)}</span>
              </span>
            </span>
          </Label>
        ))}
      </div>
    </div>
  );
}

function MemberApiKeysSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <Skeleton className="h-14 w-full" />
      <Skeleton className="h-20 w-full" />
    </div>
  );
}

function PendingInvitationsPanel() {
  const { data: invitations } = useOrganizationInvitations();

  if (invitations.length === 0) return null;

  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>待处理邀请</PanelTitle>
      </PanelHeader>
      <PanelBody>
        <div className="divide-y divide-border-dim">
          {invitations.map((invitation) => (
            <InvitationRow key={invitation.id} invitation={invitation} />
          ))}
        </div>
      </PanelBody>
    </Panel>
  );
}

interface InvitationRowProps {
  invitation: {
    id: string;
    email: string;
    inviterName: string;
    expiresAt: Date;
    acceptUrl: string;
  };
}

function InvitationRow({ invitation }: InvitationRowProps) {
  const revokeInvitation = useRevokeInvitation();
  const [copied, setCopied] = useState(false);

  function handleCopy() {
    void navigator.clipboard.writeText(invitation.acceptUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="flex items-center justify-between gap-3 px-1 py-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="flex items-center gap-2 truncate text-sm font-medium text-text-primary">
          <EnvelopeIcon size={14} className="shrink-0 text-text-secondary" />
          {invitation.email}
        </span>
        <div className="flex items-center gap-3 font-mono text-3xs text-text-secondary">
          <span>由 {invitation.inviterName} 邀请</span>
          <span>过期时间 {new Date(invitation.expiresAt).toLocaleDateString("zh-CN")}</span>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {/* The link is worth exposing because email is the one part of this that can silently
            fail - a bounced or filtered invitation is otherwise indistinguishable from one nobody
            has got round to accepting. */}
        <Button variant="outline" size="sm" className="gap-1.5" onClick={handleCopy}>
          <ClipboardTextIcon size={14} />
          {copied ? "已复制" : "复制链接"}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={revokeInvitation.isPending}
          onClick={() => revokeInvitation.mutate({ invitationId: invitation.id })}
        >
          撤销
        </Button>
      </div>
    </div>
  );
}

function InviteMemberDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [email, setEmail] = useState("");
  const inviteMember = useInviteMember();
  const trimmedEmail = email.trim();

  function handleInvite() {
    if (trimmedEmail.length === 0) return;
    inviteMember.mutate(
      { email: trimmedEmail },
      {
        onSuccess: () => {
          setEmail("");
          onOpenChange(false);
        },
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>邀请成员</DialogTitle>
          <DialogDescription>
            我们将发送加入此组织的邮件邀请链接，链接 7 天内有效。
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <div className="flex flex-col gap-2">
            <Label htmlFor="invite-email" className="font-mono text-2xs uppercase tracking-widest text-text-secondary">
              邮箱
            </Label>
            <Input
              id="invite-email"
              type="email"
              placeholder="teammate@company.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") handleInvite();
              }}
            />
          </div>
          <p className="mt-3 text-xs text-text-secondary">
            若对方已在使用 Autonoma，本组织会直接添加到其账号下，原有组织保持不变且可自由切换。
          </p>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>取消</DialogClose>
          <Button onClick={handleInvite} disabled={trimmedEmail.length === 0 || inviteMember.isPending}>
            {inviteMember.isPending ? "发送中..." : "发送邀请"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
