import { Download, Sparkles, Upload } from 'lucide-react';
import { useRef } from 'react';
import { CATEGORY_META } from '../neodb/config';
import type { CatalogAnalytics, CatalogItem } from '../neodb/types';
import { EditorialCover } from './EditorialCover';
import { StarRatingDisplay } from './StarRating';

export interface StatsViewProps {
  readonly analytics: CatalogAnalytics;
  readonly onSelectItem: (item: CatalogItem) => void;
  readonly onOpenAiCritic: () => void;
  readonly onExportJson: () => void;
  readonly onExportCsv: () => void;
  readonly onExportMarkdown: () => void;
  readonly onImportFile: (filename: string, text: string) => void;
}

export function StatsView({
  analytics,
  onSelectItem,
  onOpenAiCritic,
  onExportJson,
  onExportCsv,
  onExportMarkdown,
  onImportFile,
}: StatsViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const maxRatingBucketCount = Math.max(
    1,
    ...analytics.ratingDistribution.map((b) => b.count),
  );
  const maxMonthlyCount = Math.max(
    1,
    ...analytics.monthlyActivity.map((m) => m.count),
  );

  // Donut chart geometry (r = 52, circumference = 2 * pi * 52)
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const activeSegments = analytics.categoryBreakdown.filter((seg) => seg.count > 0);
  let cumulativeFraction = 0;

  return (
    <div className="space-y-6" data-testid="neodb-stats-view">
      {/* Header Banner */}
      <section className="rounded-2xl bg-gradient-to-br from-[#083B66] via-[#0C4A7E] to-[#145C8E] text-white p-6 sm:p-7 flex flex-col md:flex-row md:items-end justify-between gap-4 shadow-sm">
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#F7C5A8]">
            Year in Culture · 年度文化志
          </div>
          <h1 className="font-editorial text-2xl sm:text-3xl font-bold tracking-tight">
            Personal Cultural Museum & Archive
          </h1>
          <p className="text-sm text-[#D6E6F3] max-w-2xl">
            Inspect your 10-point NeoDB rating curve, 6-domain cultural balance, monthly marking
            cadence, and portable JSON / CSV / Markdown backups.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenAiCritic}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#E9795D] hover:bg-[#D9644A] text-white text-xs sm:text-sm font-semibold shadow-xs transition-colors shrink-0 cursor-pointer"
        >
          <Sparkles className="w-4 h-4" />
          <span>Curate Next Deep Cuts</span>
        </button>
      </section>

      {/* Editorial KPI Strip */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
        <div className="rounded-xl bg-white border border-[#E5DDD0] p-4">
          <div className="text-[11px] uppercase tracking-wider font-semibold text-[#7E7062]">
            Catalog Works
          </div>
          <div className="font-editorial text-3xl font-bold text-[#083B66] mt-1 tabular-nums">
            {analytics.totalItems}
          </div>
          <div className="text-xs text-[#736658] mt-0.5">
            {analytics.wishlistCount} wishlist · {analytics.progressCount} active
          </div>
        </div>

        <div className="rounded-xl bg-white border border-[#E5DDD0] p-4">
          <div className="text-[11px] uppercase tracking-wider font-semibold text-[#7E7062]">
            Completed 看过/读过
          </div>
          <div className="font-editorial text-3xl font-bold text-[#4B6E36] mt-1 tabular-nums">
            {analytics.completedCount}
          </div>
          <div className="text-xs text-[#736658] mt-0.5">
            {analytics.droppedCount} dropped / shelved
          </div>
        </div>

        <div className="rounded-xl bg-white border border-[#E5DDD0] p-4">
          <div className="text-[11px] uppercase tracking-wider font-semibold text-[#7E7062]">
            Mean NeoDB Score
          </div>
          <div className="font-editorial text-3xl font-bold text-[#D9644A] mt-1 tabular-nums">
            {analytics.averageRating10 !== null ? analytics.averageRating10.toFixed(1) : '—'}
            <span className="text-sm font-normal text-[#8D8173]"> /10</span>
          </div>
          <div className="text-xs text-[#736658] mt-0.5">
            {analytics.averageStars !== null
              ? `${analytics.averageStars.toFixed(2)} ★ avg (${analytics.ratedCount} rated)`
              : 'No rated works yet'}
          </div>
        </div>

        <div className="rounded-xl bg-white border border-[#E5DDD0] p-4">
          <div className="text-[11px] uppercase tracking-wider font-semibold text-[#7E7062]">
            Comments & Notes
          </div>
          <div className="font-editorial text-3xl font-bold text-[#083B66] mt-1 tabular-nums">
            {analytics.reviewsCount}
          </div>
          <div className="text-xs text-[#736658] mt-0.5">entries with written notes</div>
        </div>

        <div className="rounded-xl bg-white border border-[#E5DDD0] p-4 col-span-2 sm:col-span-1">
          <div className="text-[11px] uppercase tracking-wider font-semibold text-[#7E7062]">
            Curated Lists
          </div>
          <div className="font-editorial text-3xl font-bold text-[#6B3A5E] mt-1 tabular-nums">
            {analytics.collectionsCount}
          </div>
          <div className="text-xs text-[#736658] mt-0.5">reading & film clubs</div>
        </div>
      </section>

      {/* Charts Row 1: 10-Point Rating Distribution Bar Chart + Category Breakdown Donut */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* SVG Rating Distribution Bar Chart */}
        <div
          data-testid="neodb-rating-chart"
          className="lg:col-span-7 rounded-2xl bg-white border border-[#E5DDD0] p-5 space-y-4"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="font-editorial text-lg font-bold text-[#083B66]">
                10-Point Rating Distribution
              </h2>
              <p className="text-xs text-[#75685A]">
                Authentic NeoDB half-star scale from 0.5★ (1) to 5.0★ (10)
              </p>
            </div>
            {analytics.averageRating10 !== null && (
              <span className="px-2.5 py-1 rounded-full bg-[#FCECE6] text-[#9E3F28] text-xs font-semibold tabular-nums">
                Avg {analytics.averageRating10.toFixed(1)}/10
              </span>
            )}
          </div>

          <div className="w-full overflow-x-auto">
            <svg
              viewBox="0 0 460 190"
              className="w-full h-48 min-w-[360px]"
              role="img"
              aria-label="NeoDB 10-point rating distribution bar chart"
            >
              {/* Baseline gridlines */}
              <line x1="24" y1="24" x2="444" y2="24" stroke="#EFE8DC" strokeDasharray="3 3" />
              <line x1="24" y1="84" x2="444" y2="84" stroke="#EFE8DC" strokeDasharray="3 3" />
              <line x1="24" y1="144" x2="444" y2="144" stroke="#D8CCBA" strokeWidth="1.2" />

              {analytics.ratingDistribution.map((bucket, idx) => {
                const barWidth = 28;
                const slotWidth = 42;
                const x = 28 + idx * slotWidth;
                const maxBarHeight = 114;
                const barHeight =
                  bucket.count > 0
                    ? Math.max(10, (bucket.count / maxRatingBucketCount) * maxBarHeight)
                    : 3;
                const y = 144 - barHeight;
                const fill =
                  bucket.score10 >= 9
                    ? '#D9644A'
                    : bucket.score10 >= 7
                      ? '#E8924F'
                      : bucket.score10 >= 5
                        ? '#6E8F58'
                        : '#8BA8BE';

                return (
                  <g key={bucket.score10}>
                    <rect
                      x={x}
                      y={y}
                      width={barWidth}
                      height={barHeight}
                      rx="5"
                      fill={bucket.count > 0 ? fill : '#EFE8DC'}
                    >
                      <title>
                        {`${bucket.stars.toFixed(1)}★ (${bucket.score10}/10): ${bucket.count} works (${bucket.percentage}%)`}
                      </title>
                    </rect>
                    {bucket.count > 0 && (
                      <text
                        x={x + barWidth / 2}
                        y={y - 5}
                        textAnchor="middle"
                        fontSize="10.5"
                        fontWeight="700"
                        fill="#3B332B"
                      >
                        {bucket.count}
                      </text>
                    )}
                    <text
                      x={x + barWidth / 2}
                      y="162"
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="600"
                      fill="#5A4F44"
                    >
                      {bucket.stars.toFixed(1)}★
                    </text>
                    <text
                      x={x + barWidth / 2}
                      y="176"
                      textAnchor="middle"
                      fontSize="9"
                      fill="#948779"
                    >
                      {bucket.score10}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        {/* SVG Category Breakdown Donut */}
        <div
          data-testid="neodb-category-donut"
          className="lg:col-span-5 rounded-2xl bg-white border border-[#E5DDD0] p-5 space-y-4"
        >
          <div>
            <h2 className="font-editorial text-lg font-bold text-[#083B66]">
              Category Breakdown
            </h2>
            <p className="text-xs text-[#75685A]">
              Balance across Books, Movies, TV, Music, Games & Podcasts
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-5">
            <svg
              viewBox="0 0 144 144"
              className="w-36 h-36 shrink-0"
              role="img"
              aria-label="Cultural category breakdown donut chart"
            >
              <circle
                cx="72"
                cy="72"
                r={radius}
                fill="none"
                stroke="#F3ECE1"
                strokeWidth="20"
              />
              {activeSegments.map((seg) => {
                const fraction =
                  analytics.totalItems > 0 ? seg.count / analytics.totalItems : 0;
                const dashLen = fraction * circumference;
                const dashOffset = -cumulativeFraction * circumference;
                cumulativeFraction += fraction;

                return (
                  <circle
                    key={seg.category}
                    cx="72"
                    cy="72"
                    r={radius}
                    fill="none"
                    stroke={CATEGORY_META[seg.category].accentHex}
                    strokeWidth="20"
                    strokeDasharray={`${dashLen} ${circumference - dashLen}`}
                    strokeDashoffset={dashOffset}
                    transform="rotate(-90 72 72)"
                  >
                    <title>
                      {`${CATEGORY_META[seg.category].pluralLabel}: ${seg.count} (${seg.sharePercentage}%)`}
                    </title>
                  </circle>
                );
              })}
              <text
                x="72"
                y="68"
                textAnchor="middle"
                fontSize="22"
                fontWeight="700"
                fontFamily="Georgia, serif"
                fill="#083B66"
              >
                {analytics.totalItems}
              </text>
              <text
                x="72"
                y="84"
                textAnchor="middle"
                fontSize="9.5"
                fontWeight="600"
                fill="#7D7062"
              >
                WORKS
              </text>
            </svg>

            <div className="flex-1 w-full space-y-2">
              {analytics.categoryBreakdown.map((row) => {
                const meta = CATEGORY_META[row.category];
                return (
                  <div
                    key={row.category}
                    className="flex items-center justify-between text-xs gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: meta.accentHex }}
                      />
                      <span className="font-medium text-[#2E2721] truncate">
                        {meta.pluralLabel}
                      </span>
                      <span className="text-[11px] text-[#8B7E70]">{meta.zhLabel}</span>
                    </div>
                    <div className="tabular-nums text-[#4E443A] shrink-0">
                      <span className="font-semibold">{row.count}</span>
                      <span className="text-[#8E8173] ml-1.5">
                        ({row.sharePercentage}%)
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Monthly Cultural Activity Timeline */}
      <section
        data-testid="neodb-monthly-timeline"
        className="rounded-2xl bg-white border border-[#E5DDD0] p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-editorial text-lg font-bold text-[#083B66]">
              Monthly Cultural Activity Timeline
            </h2>
            <p className="text-xs text-[#75685A]">
              Works marked (light indigo) vs completed (deep indigo) over the last 12 months
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-[#6B5E52]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#C3D8EA]" />
              All Marks
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#083B66]" />
              Completed
            </span>
          </div>
        </div>

        <div className="w-full overflow-x-auto">
          <svg
            viewBox="0 0 640 165"
            className="w-full h-44 min-w-[480px]"
            role="img"
            aria-label="Monthly cultural activity timeline chart"
          >
            <line x1="20" y1="24" x2="620" y2="24" stroke="#EFE8DC" strokeDasharray="3 3" />
            <line x1="20" y1="74" x2="620" y2="74" stroke="#EFE8DC" strokeDasharray="3 3" />
            <line x1="20" y1="126" x2="620" y2="126" stroke="#D8CCBA" strokeWidth="1.2" />

            {analytics.monthlyActivity.map((point, idx) => {
              const slotW = 50;
              const barW = 24;
              const x = 26 + idx * slotW;
              const maxH = 96;
              const totalH =
                point.count > 0
                  ? Math.max(10, (point.count / maxMonthlyCount) * maxH)
                  : 3;
              const compH =
                point.completedCount > 0
                  ? Math.max(8, (point.completedCount / maxMonthlyCount) * maxH)
                  : 0;

              return (
                <g key={point.monthKey}>
                  <rect
                    x={x}
                    y={126 - totalH}
                    width={barW}
                    height={totalH}
                    rx="4"
                    fill={point.count > 0 ? '#C3D8EA' : '#EFE8DC'}
                  >
                    <title>
                      {`${point.monthKey}: ${point.count} marked (${point.completedCount} completed)`}
                    </title>
                  </rect>
                  {compH > 0 && (
                    <rect
                      x={x}
                      y={126 - compH}
                      width={barW}
                      height={compH}
                      rx="4"
                      fill="#083B66"
                    />
                  )}
                  {point.count > 0 && (
                    <text
                      x={x + barW / 2}
                      y={126 - totalH - 5}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="700"
                      fill="#083B66"
                    >
                      {point.count}
                    </text>
                  )}
                  <text
                    x={x + barW / 2}
                    y="144"
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="600"
                    fill="#5A4F44"
                  >
                    {point.shortLabel}
                  </text>
                  <text
                    x={x + barW / 2}
                    y="157"
                    textAnchor="middle"
                    fontSize="8.5"
                    fill="#9A8E80"
                  >
                    {point.monthKey.slice(2, 4)}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </section>

      {/* Hall of Fame + Top Tags + Portable Archive Studio */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 rounded-2xl bg-white border border-[#E5DDD0] p-5 space-y-3.5">
          <div>
            <h2 className="font-editorial text-lg font-bold text-[#083B66]">
              Highest-Rated Hall of Fame (4.5★+)
            </h2>
            <p className="text-xs text-[#75685A]">
              Defining works anchoring your taste profile
            </p>
          </div>

          {analytics.hallOfFame.length === 0 ? (
            <p className="text-xs italic text-[#8A7D6F]">
              Rate works 4.5★ or 5.0★ to spotlight them here.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {analytics.hallOfFame.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectItem(item)}
                  className="flex items-center gap-3 p-2.5 rounded-xl bg-[#FAF6F0] hover:bg-[#F3ECE1] border border-[#EAE0CF] text-left transition-colors cursor-pointer"
                >
                  <EditorialCover item={item} size="mini" />
                  <div className="min-w-0 flex-1">
                    <div className="font-editorial text-sm font-bold text-[#083B66] truncate">
                      {item.title}
                    </div>
                    <div className="text-[11px] text-[#7A6D60] truncate">
                      {item.creator || CATEGORY_META[item.category].label}
                    </div>
                    <div className="mt-1">
                      <StarRatingDisplay rating10={item.rating10} size="sm" />
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 space-y-5">
          {/* Top Tags */}
          <div className="rounded-2xl bg-white border border-[#E5DDD0] p-5 space-y-3">
            <h2 className="font-editorial text-lg font-bold text-[#083B66]">
              Recurring Themes & Tags
            </h2>
            {analytics.topTags.length === 0 ? (
              <p className="text-xs italic text-[#8A7D6F]">Add tags to catalog works to build your cloud.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {analytics.topTags.map((t) => (
                  <span
                    key={t.tag}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F3ECE1] border border-[#E2D6C5] text-xs text-[#4C4137]"
                  >
                    <span>#{t.tag}</span>
                    <span className="text-[10px] font-bold text-[#C95D42] tabular-nums">
                      {t.count}
                    </span>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Portable Archive Studio */}
          <div className="rounded-2xl bg-[#FAF4EA] border border-[#E2D5C0] p-5 space-y-3">
            <div>
              <h2 className="font-editorial text-lg font-bold text-[#083B66]">
                Portable Cultural Archive
              </h2>
              <p className="text-xs text-[#6B5F53]">
                Your library belongs to you. Export or import anytime with zero lock-in.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onExportJson}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white hover:bg-[#FAF6F0] border border-[#DED4C4] text-xs font-semibold text-[#083B66] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export JSON</span>
              </button>
              <button
                type="button"
                onClick={onExportCsv}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white hover:bg-[#FAF6F0] border border-[#DED4C4] text-xs font-semibold text-[#083B66] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                onClick={onExportMarkdown}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white hover:bg-[#FAF6F0] border border-[#DED4C4] text-xs font-semibold text-[#083B66] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Markdown</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#083B66] hover:bg-[#0B4D85] text-white text-xs font-semibold cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Import Archive</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,.csv,application/json,text/csv"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => {
                    if (typeof reader.result === 'string') {
                      onImportFile(file.name, reader.result);
                    }
                  };
                  reader.readAsText(file);
                  e.target.value = '';
                }}
              />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
