import type { ChartSeriesItem } from '@/src/interactive/schemas/protocol';

export interface SeriesSummaryStats {
  key: string;
  label: string;
  count: number;
  sum: number;
  avg: number;
  min: number;
  max: number;
}

export class VisualizationManager {
  computeSeriesStats(
    data: Array<Record<string, string | number>>,
    series: ChartSeriesItem[]
  ): SeriesSummaryStats[] {
    return series
      .map((s) => {
        const values = data
          .map((row) => Number(row[s.key]))
          .filter((v) => Number.isFinite(v));
        if (values.length === 0) return null;
        const sum = values.reduce((acc, v) => acc + v, 0);
        return {
          key: s.key,
          label: s.label,
          count: values.length,
          sum: Math.round(sum * 100) / 100,
          avg: Math.round((sum / values.length) * 100) / 100,
          min: Math.min(...values),
          max: Math.max(...values),
        };
      })
      .filter((x): x is SeriesSummaryStats => x !== null);
  }
}

export const visualizationManager = new VisualizationManager();
