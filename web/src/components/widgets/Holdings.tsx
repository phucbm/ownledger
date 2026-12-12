import { Money } from "@/components/Money";
import { WidgetCard } from "@/components/WidgetCard";
import { useI18n } from "@/i18n";
import { dayMonth } from "@/lib/dates";
import { formatNumber } from "@/lib/format";
import { useHoldings, useMe } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { useWidgetTitle, type WidgetProps } from "./shared";

/** Per holding account (gold, silver, funds...): quantity, average cost, latest price with its date, value and gain. */
export default function Holdings({ widget, menu }: WidgetProps) {
  const { t, lang } = useI18n();
  const title = useWidgetTitle(widget, "widget.holdings");
  const on = Boolean(useMe().data?.features?.holdings);
  const { data, error, isLoading } = useHoldings(on);
  const rows = data?.rows ?? [];
  const tone = (n: number | null) => (n === null || n === 0 ? "text-muted-foreground" : n > 0 ? "text-positive" : "text-critical");
  return (
    <WidgetCard title={title} titleHref="#/accounts" menu={menu} loading={on && isLoading} error={on ? error?.message : undefined} empty={!on || (data && rows.length === 0) ? t("holdings.empty") : undefined}>
      {data && rows.length > 0 && (
        <>
          <ul className="flex flex-col divide-y">
            {rows.map((r) => (
              <li key={r.account}>
                <a href={`#/transactions?account=${encodeURIComponent(r.account)}`} className="flex min-h-11 items-start gap-2 rounded-md py-1.5 outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm">{r.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {formatNumber(r.qty, lang, 2)} {r.unit ?? r.asset}
                      {r.avg_cost !== null && <> · {t("holdings.avg", { v: formatNumber(r.avg_cost, lang) })}</>}
                    </span>
                    <span className={cn("text-xs", r.stale_price || r.price === null ? "text-warning" : "text-muted-foreground")}>
                      {r.price !== null && r.price_date ? t("holdings.price", { v: formatNumber(r.price, lang), date: dayMonth(r.price_date) }) : t("holdings.noPrice")}
                      {r.stale_price && <> · {t("holdings.stale")}</>}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end">
                    <Money amount={r.value} mode="short" className="text-sm font-medium" />
                    {r.gain !== null && (
                      <span className={cn("text-xs tabular-nums", tone(r.gain))}>
                        <Money amount={r.gain} mode="short" plus />
                        {r.gain_pct !== null && <> ({r.gain_pct > 0 ? "+" : ""}{formatNumber(r.gain_pct, lang, 1)}%)</>}
                      </span>
                    )}
                  </span>
                </a>
              </li>
            ))}
          </ul>
          <p className="flex items-baseline justify-between border-t pt-2 text-sm">
            <span className="text-muted-foreground">{t("holdings.total")}</span>
            <span className={cn("font-medium", tone(data.total.gain))}>
              <Money amount={data.total.gain} mode="short" plus />
            </span>
          </p>
        </>
      )}
    </WidgetCard>
  );
}
