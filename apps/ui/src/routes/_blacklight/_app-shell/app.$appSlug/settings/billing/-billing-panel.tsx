import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Checkbox,
  Input,
  Label,
  Panel,
  PanelBody,
  PanelHeader,
  PanelTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@autonoma/blacklight";
import { BILLING_PROVIDERS } from "@autonoma/types";
import { CreditCardIcon } from "@phosphor-icons/react/CreditCard";
import { GiftIcon } from "@phosphor-icons/react/Gift";
import { LightningIcon } from "@phosphor-icons/react/Lightning";
import { TerminalWindowIcon } from "@phosphor-icons/react/TerminalWindow";
import { formatSubscriptionStatus, formatTransactionType } from "lib/billing/formatters";
import { formatDate } from "lib/format";
import {
  useBillingStatus,
  useCreateCheckoutSession,
  useCreatePortalSession,
  usePurchaseVercelCredits,
  useRedeemPromoCode,
  useTopupPackages,
  useUpdateAutoTopUp,
} from "lib/query/billing.queries";
import { toastManager } from "lib/toast-manager";
import { useEffect, useState } from "react";
import { ComputePricingPanel } from "./-compute-pricing-panel";
import { SpendCapFields } from "./-spend-cap-fields";
import { VercelOveragePanel } from "./-vercel-overage-panel";

/** Why a Vercel credit purchase was refused, in the customer's terms. */
const PURCHASE_REFUSAL_TITLES: Record<"spend_cap_exceeded" | "awaiting_payment" | "not_supported", string> = {
  spend_cap_exceeded: "本次购买将超出当前周期的消费上限",
  awaiting_payment: "上一笔额度购买仍在等待支付",
  not_supported: "当前套餐不支持购买额度",
};

export function BillingPanel() {
  const { data } = useBillingStatus();
  const { data: topupPackages } = useTopupPackages();
  const createCheckout = useCreateCheckoutSession();
  const createPortal = useCreatePortalSession();
  const updateAutoTopUp = useUpdateAutoTopUp();
  const redeemPromo = useRedeemPromoCode();
  const purchaseVercelCredits = usePurchaseVercelCredits();

  const [promoCode, setPromoCode] = useState("");
  const [autoTopUpEnabled, setAutoTopUpEnabled] = useState(data.autoTopUpEnabled);
  const [autoTopUpThreshold, setAutoTopUpThreshold] = useState(String(data.autoTopUpThreshold));
  const [autoTopUpPackageId, setAutoTopUpPackageId] = useState(data.autoTopUpPackageId ?? "");

  useEffect(() => {
    setAutoTopUpEnabled(data.autoTopUpEnabled);
    setAutoTopUpThreshold(String(data.autoTopUpThreshold));
    setAutoTopUpPackageId(data.autoTopUpPackageId ?? "");
  }, [data.autoTopUpEnabled, data.autoTopUpThreshold, data.autoTopUpPackageId]);

  // Vercel-provisioned orgs pay through Vercel's own billing, never Stripe: the billing portal is
  // the wrong destination and would fail outright, since these orgs have no stripeCustomerId. Both
  // rails DO sell the same credit packages - the buy button routes by rail rather than hiding.
  // Top-up controls show on both rails: a Vercel org buys the same packages, and its recharge is
  // granted and invoiced on the installation rather than charged to a card here. The overage panel
  // sits above them and is Vercel-only, being that rail's own pay-per-usage ceiling.
  const isVercel = data.provider === BILLING_PROVIDERS.VERCEL;

  const topupBalance = Math.max(0, data.creditBalance - data.subscriptionCreditBalance);
  const thresholdValue = Number.parseInt(autoTopUpThreshold, 10);
  const canSaveAutoTopUp =
    Number.isFinite(thresholdValue) &&
    thresholdValue >= 0 &&
    (!autoTopUpEnabled || (autoTopUpPackageId.length > 0 && data.hasSavedPaymentMethod)) &&
    (autoTopUpEnabled !== data.autoTopUpEnabled ||
      thresholdValue !== data.autoTopUpThreshold ||
      autoTopUpPackageId !== (data.autoTopUpPackageId ?? ""));

  /**
   * Both rails sell the same catalog at the same price; only the settlement differs. Stripe
   * redirects to Checkout and grants on the webhook; Vercel grants immediately and puts the charge
   * on the installation's next invoice, so there is nowhere to redirect to.
   */
  function handleBuyPackage(packageId: string) {
    if (isVercel) {
      purchaseVercelCredits.mutate(
        { packageId },
        {
          onSuccess: (result) => {
            if (!result.purchased) {
              toastManager.add({ type: "error", title: PURCHASE_REFUSAL_TITLES[result.reason] });
              return;
            }
            toastManager.add({
              type: "success",
              title: `已增加 ${result.creditsGranted.toLocaleString()} 额度，将在下期 Vercel 账单中计费`,
            });
          },
        },
      );
      return;
    }

    const returnPath = `${window.location.pathname}${window.location.search}`;
    createCheckout.mutate(
      { returnPath, packageId },
      {
        onSuccess: (result) => {
          if (result.url == null) return;
          window.location.href = result.url;
        },
      },
    );
  }

  function handleOpenPortal() {
    const returnPath = `${window.location.pathname}${window.location.search}`;
    createPortal.mutate(
      { returnPath },
      {
        onSuccess: (result) => {
          if (result.url == null) return;
          window.location.href = result.url;
        },
      },
    );
  }

  function handleSaveAutoTopUp() {
    if (!Number.isFinite(thresholdValue) || thresholdValue < 0) return;
    if (autoTopUpEnabled && autoTopUpPackageId.length === 0) return;
    updateAutoTopUp.mutate({
      enabled: autoTopUpEnabled,
      threshold: thresholdValue,
      packageId: autoTopUpPackageId.length > 0 ? autoTopUpPackageId : undefined,
    });
  }

  function handleRedeemPromoCode() {
    const code = promoCode.trim();
    if (code.length === 0) return;

    redeemPromo.mutate(
      { code },
      {
        onSuccess: (result) => {
          setPromoCode("");
          toastManager.add({
            type: "success",
            title: `兑换码已生效：已增加 ${result.grantedCredits.toLocaleString()} 额度`,
          });
        },
      },
    );
  }

  return (
    <div className="space-y-4">
      {data.unlimitedCredits && (
        <Alert>
          <AlertTitle>无限额度</AlertTitle>
          <AlertDescription>
            当前组织不按用量计费。运行、预览环境和 CLI 请求不会被拒绝，也不会从下方余额中扣减；每笔消耗仍会记录在历史明细中供参考。
          </AlertDescription>
        </Alert>
      )}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Panel>
          <PanelHeader>
            <PanelTitle>总额度</PanelTitle>
          </PanelHeader>
          <PanelBody>
            <p className="text-3xl font-semibold text-text-primary">
              {data.unlimitedCredits ? "无限" : data.creditBalance.toLocaleString()}
            </p>
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader>
            <PanelTitle>订阅额度</PanelTitle>
          </PanelHeader>
          <PanelBody>
            <p className="text-3xl font-semibold text-text-primary">
              {data.subscriptionCreditBalance.toLocaleString()}
            </p>
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader>
            <PanelTitle>充值额度</PanelTitle>
          </PanelHeader>
          <PanelBody className="space-y-3">
            <p className="text-3xl font-semibold text-text-primary">{topupBalance.toLocaleString()}</p>
            <div className="space-y-1.5">
              {topupPackages.length === 0 ? (
                <p className="text-2xs text-text-secondary">暂无可用的充值套餐。</p>
              ) : (
                topupPackages.map((pkg) => (
                  <Button
                    key={pkg.id}
                    variant="outline"
                    className="h-auto w-full flex-col items-start gap-1 py-2"
                    onClick={() => handleBuyPackage(pkg.id)}
                    disabled={createCheckout.isPending || purchaseVercelCredits.isPending}
                    aria-label={`billing-buy-topup-${pkg.id}`}
                  >
                    {/* Stacked, not name-left/price-right: this panel is one of four columns, so a
                          single row cannot hold a name beside "$100.00 · 150,000 credits" without the
                          Button's whitespace-nowrap pushing it out through the side of the panel. Each
                          line gets the full width, and min-w-0 lets an overlong name ellipse instead. */}
                    <span className="flex w-full min-w-0 items-center gap-2">
                      <LightningIcon size={14} />
                      <span className="truncate" title={pkg.name}>
                        {pkg.name}
                      </span>
                    </span>
                    <span className="w-full truncate text-left font-mono text-2xs text-text-secondary">
                      ${(pkg.priceCents / 100).toFixed(2)} · {pkg.creditsGranted.toLocaleString()} 额度
                    </span>
                  </Button>
                ))
              )}
            </div>
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader>
            <PanelTitle className="flex items-center gap-2">
              <TerminalWindowIcon size={14} />
              AI CLI 用量
            </PanelTitle>
          </PanelHeader>
          <PanelBody className="space-y-1">
            <p className="text-3xl font-semibold text-text-primary">{data.cliCreditsSpent.toLocaleString()}</p>
            <p className="text-2xs text-text-secondary">规划 CLI 累计消耗的额度</p>
          </PanelBody>
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel>
          <PanelHeader>
            <PanelTitle>订阅</PanelTitle>
          </PanelHeader>
          <PanelBody className="space-y-4">
            <Alert>
              <AlertTitle>状态</AlertTitle>
              <AlertDescription className="flex items-center gap-2">
                <span className="rounded border border-border-dim px-2 py-1 text-2xs">
                  {formatSubscriptionStatus(data.subscriptionStatus)}
                </span>
                {data.currentPeriodEnd != null ? (
                  <span>当前周期截止至 {formatDate(data.currentPeriodEnd)}</span>
                ) : null}
              </AlertDescription>
            </Alert>

            {isVercel ? (
              <p className="text-sm text-text-secondary">你的套餐和账单在 Vercel 控制台中管理。</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  onClick={handleOpenPortal}
                  disabled={createPortal.isPending}
                  aria-label="billing-open-portal"
                >
                  <CreditCardIcon size={14} />
                  打开账单门户
                </Button>
              </div>
            )}
          </PanelBody>
        </Panel>

        {isVercel ? <VercelOveragePanel /> : null}

        <Panel>
          <PanelHeader>
            <PanelTitle>充值控制</PanelTitle>
          </PanelHeader>
          <PanelBody className="space-y-4">
            <p className="font-mono text-2xs uppercase tracking-widest text-text-secondary">自动充值</p>

            {/* The only place a failed recharge surfaces reliably: it fires from whichever host ran
                  the deduction, and only the API host can send the email. Recorded on the customer
                  row, so this renders regardless. */}
            {data.autoTopUpLastFailureReason != null ? (
              <Alert variant="warning" aria-label="billing-auto-topup-failure">
                <AlertTitle>自动充值未成功</AlertTitle>
                <AlertDescription>
                  {data.autoTopUpLastFailureReason === "no_payment_method"
                    ? "当前没有可用于扣款的已保存支付方式，请先购买一次套餐以绑定银行卡。"
                    : "已保存的支付方式扣款被拒，请更新支付方式后再次购买套餐以确认新卡可用。"}
                  {data.autoTopUpLastFailureAt != null
                    ? ` 上次尝试时间：${formatDate(data.autoTopUpLastFailureAt)}。`
                    : ""}
                </AlertDescription>
              </Alert>
            ) : null}

            <label htmlFor="billing-auto-topup-enabled" className="flex items-center gap-3">
              <Checkbox
                id="billing-auto-topup-enabled"
                checked={autoTopUpEnabled}
                disabled={!data.hasSavedPaymentMethod}
                onCheckedChange={(checked) => setAutoTopUpEnabled(checked === true)}
              />
              <span className="text-sm text-text-secondary">额度不足时启用自动充值</span>
            </label>

            {/* A card is only saved by completing a purchase, so an org that has never bought one has
                  nothing for auto top-up to charge. Said here rather than left to fail on save, which is
                  how it read before: the setting stored fine and simply never fired. */}
            {!data.hasSavedPaymentMethod ? (
              <p className="text-2xs text-text-secondary">
                请先购买一次套餐以保存支付方式。自动充值将从该卡扣款，绑定前无法启用。
              </p>
            ) : null}

            <div className="space-y-2">
              <Label htmlFor="billing-auto-topup-threshold">触发阈值</Label>
              <Input
                id="billing-auto-topup-threshold"
                type="number"
                min={0}
                value={autoTopUpThreshold}
                onChange={(e) => setAutoTopUpThreshold(e.target.value)}
                aria-label="billing-auto-topup-threshold"
              />
              <p className="font-mono text-3xs text-text-secondary">
                当余额低于此数值时，系统将自动尝试发起充值扣款。
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="billing-auto-topup-package">自动充值套餐</Label>
              <Select value={autoTopUpPackageId} onValueChange={(value) => setAutoTopUpPackageId(value ?? "")}>
                <SelectTrigger id="billing-auto-topup-package" className="w-full">
                  <SelectValue placeholder="请选择套餐">
                    {topupPackages.find((pkg) => pkg.id === autoTopUpPackageId)?.name}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {topupPackages.map((pkg) => (
                    <SelectItem key={pkg.id} value={pkg.id}>
                      {pkg.name} - ${(pkg.priceCents / 100).toFixed(2)} / {pkg.creditsGranted.toLocaleString()}{" "}
                      额度
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <Button
              variant="outline"
              onClick={handleSaveAutoTopUp}
              disabled={!canSaveAutoTopUp || updateAutoTopUp.isPending}
              aria-label="billing-auto-topup-save"
            >
              保存自动充值设置
            </Button>
          </PanelBody>
        </Panel>
      </div>

      {/* Its own panel rather than a section of "Top-up controls": the cap governs credit purchases
          on BOTH rails and both rails' auto top-up, so it reads as a peer of them rather than as a
          detail of one. */}
      <Panel>
        <PanelHeader>
          <PanelTitle>消费上限</PanelTitle>
        </PanelHeader>
        <PanelBody>
          <SpendCapFields />
        </PanelBody>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel>
          <PanelHeader>
            <PanelTitle>礼品卡 / 兑换码</PanelTitle>
          </PanelHeader>
          <PanelBody className="space-y-3">
            <div className="flex gap-2">
              <Input
                value={promoCode}
                onChange={(e) => setPromoCode(e.target.value)}
                placeholder="0bugs"
                aria-label="billing-promo-code-input"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleRedeemPromoCode();
                  }
                }}
              />
              <Button
                onClick={handleRedeemPromoCode}
                disabled={promoCode.trim().length === 0 || redeemPromo.isPending}
                aria-label="billing-promo-code-redeem"
              >
                <GiftIcon size={14} />
                兑换
              </Button>
            </div>
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader>
            <PanelTitle>近期交易记录</PanelTitle>
          </PanelHeader>
          <PanelBody className="space-y-2">
            {data.transactions.length === 0 ? (
              <p className="text-sm text-text-secondary">
                暂无交易记录。预览环境部署和测试运行会扣减额度，产生的每笔记录都会显示在此处。
              </p>
            ) : (
              data.transactions.slice(0, 10).map((tx) => (
                <div
                  key={tx.id}
                  className="flex items-center justify-between rounded-md border border-border-dim px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-2xs text-text-primary">{formatTransactionType(tx.type)}</p>
                    <p className="font-mono text-3xs text-text-secondary">{formatDate(tx.createdAt)}</p>
                  </div>
                  <p className={`font-mono text-xs ${tx.amount >= 0 ? "text-status-success" : "text-text-primary"}`}>
                    {tx.amount > 0 ? "+" : ""}
                    {tx.amount}
                  </p>
                </div>
              ))
            )}
          </PanelBody>
        </Panel>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <ComputePricingPanel />
      </div>
    </div>
  );
}
