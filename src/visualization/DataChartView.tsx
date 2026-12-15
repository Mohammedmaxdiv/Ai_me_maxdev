import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ChartSeriesItem } from '@/src/interactive/schemas/protocol';
import { visualizationManager } from '@/src/visualization/VisualizationManager';
import { useAppStore } from '@/src/stores/useAppStore';

interface DataChartViewProps {
  title: string;
  chartType: 'bar' | 'line' | 'pie' | 'scatter';
  xKey: string;
  yKey?: string;
  series: ChartSeriesItem[];
  data: Array<Record<string, string | number>>;
}

const CHART_COLORS = ['#0f766e', '#2563eb', '#d97706', '#059669', '#dc2626', '#7c3aed'];

export function DataChartView({
  title,
  chartType,
  xKey,
  yKey,
  series,
  data,
}: DataChartViewProps) {
  const lang = useAppStore((s) => s.settings.language);
  const effectiveSeries =
    series.length > 0 ? series : [{ key: yKey || 'value', label: yKey || 'Value' }];
  const stats = visualizationManager.computeSeriesStats(data, effectiveSeries);

  if (!data || data.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-400">
        {lang === 'ar' ? 'لا توجد بيانات لعرض الرسم البياني.' : 'No data available for chart.'}
      </div>
    );
  }

  const primarySeriesKey = effectiveSeries[0]?.key || yKey || 'value';

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/80">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-slate-900 dark:text-white" dir="auto">
          {title}
        </h4>
        <span className="tabular-nums text-xs text-slate-500 dark:text-slate-400">
          {data.length} {lang === 'ar' ? 'نقطة بيانات' : 'data points'}
        </span>
      </div>

      {/* Deterministic statistical summary bar */}
      {stats.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-4 border-b border-slate-100 pb-2.5 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300">
          {stats.slice(0, 3).map((st) => (
            <div key={st.key} className="flex flex-wrap items-center gap-2 tabular-nums">
              <span className="font-medium text-slate-800 dark:text-slate-200">{st.label}:</span>
              <span>
                {lang === 'ar' ? 'المتوسط' : 'Avg'} {st.avg}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {lang === 'ar' ? 'الأدنى' : 'Min'} {st.min}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {lang === 'ar' ? 'الأعلى' : 'Max'} {st.max}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="h-64 w-full min-w-0" dir="ltr">
        <ResponsiveContainer width="100%" height="100%">
          {chartType === 'line' ? (
            <LineChart data={data} margin={{ top: 8, right: 16, left: 4, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
              <XAxis dataKey={xKey} tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              {effectiveSeries.map((s, idx) => (
                <Line
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.label}
                  stroke={s.color || CHART_COLORS[idx % CHART_COLORS.length]}
                  strokeWidth={2}
                  dot={{ r: 3 }}
                  activeDot={{ r: 5 }}
                />
              ))}
            </LineChart>
          ) : chartType === 'pie' ? (
            <PieChart>
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Pie
                data={data}
                dataKey={primarySeriesKey}
                nameKey={xKey}
                cx="50%"
                cy="50%"
                outerRadius={88}
                label
              >
                {data.map((_, idx) => (
                  <Cell key={`cell-${idx}`} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                ))}
              </Pie>
            </PieChart>
          ) : chartType === 'scatter' ? (
            <ScatterChart margin={{ top: 8, right: 16, left: 4, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
              <XAxis dataKey={xKey} name={xKey} tick={{ fontSize: 11 }} />
              <YAxis dataKey={primarySeriesKey} name={effectiveSeries[0]?.label} tick={{ fontSize: 11 }} />
              <Tooltip cursor={{ strokeDasharray: '3 3' }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Scatter
                name={effectiveSeries[0]?.label || primarySeriesKey}
                data={data}
                fill={effectiveSeries[0]?.color || CHART_COLORS[0]}
              />
            </ScatterChart>
          ) : (
            <BarChart data={data} margin={{ top: 8, right: 16, left: 4, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
              <XAxis dataKey={xKey} tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              {effectiveSeries.map((s, idx) => (
                <Bar
                  key={s.key}
                  dataKey={s.key}
                  name={s.label}
                  fill={s.color || CHART_COLORS[idx % CHART_COLORS.length]}
                  radius={[6, 6, 0, 0]}
                />
              ))}
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}
