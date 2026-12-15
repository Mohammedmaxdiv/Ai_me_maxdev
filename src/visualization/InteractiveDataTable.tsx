import { useMemo, useState } from 'react';
import { ArrowDownUp, Search } from 'lucide-react';
import { useAppStore } from '@/src/stores/useAppStore';

interface ColumnDef {
  key: string;
  label: string;
  numeric?: boolean;
}

interface InteractiveDataTableProps {
  title?: string;
  columns: ColumnDef[];
  rows: Array<Record<string, string | number | boolean | null>>;
  searchable?: boolean;
  sortable?: boolean;
}

export function InteractiveDataTable({
  title,
  columns,
  rows,
  searchable = true,
  sortable = true,
}: InteractiveDataTableProps) {
  const lang = useAppStore((s) => s.settings.language);
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const filteredAndSorted = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = q
      ? rows.filter((row) =>
          columns.some((col) => String(row[col.key] ?? '').toLowerCase().includes(q))
        )
      : [...rows];

    if (sortKey) {
      list.sort((a, b) => {
        const va = a[sortKey];
        const vb = b[sortKey];
        const na = Number(va);
        const nb = Number(vb);
        if (!Number.isNaN(na) && !Number.isNaN(nb) && va !== '' && vb !== '') {
          return sortDir === 'asc' ? na - nb : nb - na;
        }
        const sa = String(va ?? '');
        const sb = String(vb ?? '');
        return sortDir === 'asc' ? sa.localeCompare(sb) : sb.localeCompare(sa);
      });
    }
    return list;
  }, [rows, columns, query, sortKey, sortDir]);

  const toggleSort = (key: string) => {
    if (!sortable) return;
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/80">
      {(title || searchable) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            {title && (
              <h4 className="text-sm font-semibold text-slate-900 dark:text-white" dir="auto">
                {title}
              </h4>
            )}
            <span className="tabular-nums text-xs text-slate-500 dark:text-slate-400">
              ({filteredAndSorted.length}/{rows.length})
            </span>
          </div>

          {searchable && (
            <div className="relative min-w-[180px]">
              <Search className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={lang === 'ar' ? 'بحث في الجدول...' : 'Filter rows...'}
                className="min-h-[36px] w-full rounded-xl border border-slate-200 bg-slate-50 pe-3 ps-8 text-xs text-slate-800 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          )}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="min-w-full border-collapse text-start text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-900">
              {columns.map((col) => (
                <th key={col.key} className="px-3.5 py-2.5 text-start font-semibold text-slate-700 dark:text-slate-200">
                  {sortable ? (
                    <button
                      type="button"
                      onClick={() => toggleSort(col.key)}
                      className="inline-flex items-center gap-1.5 hover:text-teal-700 dark:hover:text-teal-400"
                    >
                      <span>{col.label}</span>
                      <ArrowDownUp className="h-3 w-3 opacity-60" />
                    </button>
                  ) : (
                    col.label
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {filteredAndSorted.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-6 text-center text-slate-500 dark:text-slate-400">
                  {lang === 'ar' ? 'لا توجد صفوف مطابقة للبحث.' : 'No matching rows.'}
                </td>
              </tr>
            ) : (
              filteredAndSorted.map((row, idx) => (
                <tr key={idx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  {columns.map((col) => {
                    const val = row[col.key];
                    const isNum = col.numeric || typeof val === 'number';
                    return (
                      <td
                        key={col.key}
                        className={`px-3.5 py-2.5 text-slate-700 dark:text-slate-300 ${
                          isNum ? 'tabular-nums font-mono' : ''
                        }`}
                        dir="auto"
                      >
                        {val === null || val === undefined || val === '' ? '—' : String(val)}
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
