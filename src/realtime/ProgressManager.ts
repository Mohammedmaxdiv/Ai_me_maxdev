import type { AppTask, AppTaskStep } from '@/src/types';

export class ProgressManager {
  /**
   * Computes deterministic percentage ONLY when total steps or completed count
   * provides a real ratio. Never invents fake/random percentages.
   */
  computeDeterministicPercent(steps: AppTaskStep[]): number | null {
    if (!steps || steps.length === 0) return null;
    const completed = steps.filter((s) => s.status === 'completed').length;
    const running = steps.some((s) => s.status === 'running');
    if (completed === steps.length) return 100;
    if (completed === 0 && !running) return 0;
    if (steps.length >= 2) {
      return Math.round((completed / steps.length) * 100);
    }
    return null;
  }

  computeElapsedMs(task: Pick<AppTask, 'startedAt' | 'endedAt'>): number {
    const end = task.endedAt ?? Date.now();
    return Math.max(0, end - task.startedAt);
  }

  /**
   * Estimates remaining time only when deterministic progress is strictly > 5% and < 100%
   * and enough time has elapsed (>= 600ms) for a meaningful rate.
   */
  estimateRemainingMs(
    startedAt: number,
    progressPercent: number | null,
    status: AppTask['status']
  ): number | null {
    if (status !== 'running' || progressPercent === null) return null;
    if (progressPercent <= 5 || progressPercent >= 100) return null;
    const elapsed = Date.now() - startedAt;
    if (elapsed < 600) return null;
    const totalEstimated = (elapsed * 100) / progressPercent;
    return Math.max(0, Math.round(totalEstimated - elapsed));
  }

  formatDuration(ms: number | null | undefined, lang: 'ar' | 'en' = 'ar'): string {
    if (ms === null || ms === undefined || !Number.isFinite(ms)) {
      return lang === 'ar' ? 'غير محدد' : 'N/A';
    }
    if (ms < 1000) {
      return lang === 'ar' ? 'أقل من ثانية' : '<1s';
    }
    const sec = Math.round(ms / 1000);
    if (sec < 60) {
      return lang === 'ar' ? `${sec} ث` : `${sec}s`;
    }
    const min = Math.floor(sec / 60);
    const rem = sec % 60;
    return lang === 'ar' ? `${min} د ${rem} ث` : `${min}m ${rem}s`;
  }
}

export const progressManager = new ProgressManager();
