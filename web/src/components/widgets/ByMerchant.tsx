import { HBars } from "@/components/charts";
import { Money } from "@/components/Money";
import { WidgetCard } from "@/components/WidgetCard";
import { useI18n } from "@/i18n";
import { drillHref, monthRange } from "@/lib/drill";
import { useMe, useMerchantReport } from "@/lib/queries";
import { reportPeriod } from "./ByCategory";
import { useWidgetTitle, type WidgetProps } from "./shared";

/** Top merchants of the period (this month by default); spending with no merchant is last, so the gap is visible. */
export default function ByMerchant({ widget, menu }: WidgetProps) {
  const { t } = useI18n();
  const title = useWidgetTitle(widget, "widget.byMerchant");
  const me = useMe().data;
  const period = reportPeriod(widget.period, me?.today ?? new Date().toISOString().slice(0, 10));
  const { data, error, isLoading } = useMerchantReport(period);
  const all = (data?.rows ?? []).filter((r) => r.expense > 0);
  const named = all.filter((r) => r.key !== "(none)").sort((a, b) => b.expense - a.expense).slice(0, 7);
  const none = all.find((r) => r.key === "(none)");
  const rows = none ? [...named, none] : named;
  const range = period.length === 7 ? monthRange(period) : { from: `${period}-01-01`, to: `${period}-12-31` };
  return (
    <WidgetCard title={title} titleHref="#/reports" menu={menu} loading={isLoading} error={error?.message} empty={data && named.length === 0 ? t("bymer.empty") : undefined}>
      {data && named.length > 0 && (
        <HBars
          rows={rows.map((r) => {
            const none = r.key === "(none)";
            const amount = <Money amount={r.expense} mode="short" className="font-medium" />;
            return { key: r.key, name: none ? t("bymer.none") : r.name, value: r.expense, label: amount, meta: t("bymer.times", { n: r.count }), href: none ? undefined : drillHref({ merchant: r.name, from: range.from, to: range.to }) };
          })}
        />
      )}
    </WidgetCard>
  );
}
