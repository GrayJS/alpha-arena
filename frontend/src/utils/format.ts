/**
 * A 股量化终端格式化与导出工具
 * A 股惯例：红涨绿跌（#d92d20 上涨/盈利，#079455 下跌/亏损）
 */

export const UP_COLOR = '#d92d20';
export const DOWN_COLOR = '#079455';
export const FLAT_COLOR = '#475569';

export function getPnLColor(value: number | string | null | undefined): string {
  const num = Number(value);
  if (!Number.isFinite(num) || num === 0) return FLAT_COLOR;
  return num > 0 ? UP_COLOR : DOWN_COLOR;
}

export function formatCNY(value: number | string | null | undefined, digits: number = 2): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return '¥0.00';
  return `¥${num.toLocaleString('zh-CN', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  })}`;
}

export function formatCompactCNY(value: number | string | null | undefined): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return '¥0';
  if (Math.abs(num) >= 10000) {
    return `¥${(num / 10000).toFixed(2)}万`;
  }
  return formatCNY(num, 0);
}

export function formatSignedCNY(value: number | string | null | undefined): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return '¥0.00';
  const sign = num > 0 ? '+' : num < 0 ? '-' : '';
  return `${sign}¥${Math.abs(num).toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
}

export function formatSignedPct(value: number | string | null | undefined, digits: number = 2): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0.00%';
  const sign = num > 0 ? '+' : '';
  return `${sign}${num.toFixed(digits)}%`;
}

export function getRiskProfileMeta(riskProfile?: string): {
  label: string;
  color: string;
  bg: string;
} {
  switch (riskProfile) {
    case 'aggressive':
      return { label: '激进进取', color: '#b42318', bg: '#fef3f2' };
    case 'conservative':
      return { label: '稳健防守', color: '#067647', bg: '#ecfdf3' };
    default:
      return { label: '平衡多因子', color: '#1d4ed8', bg: '#eff6ff' };
  }
}

export function getProviderLabel(provider?: string): string {
  const map: Record<string, string> = {
    siliconflow: '硅基流动',
    dashscope: '阿里云百炼',
    deepseek: 'DeepSeek 官方',
    openai: 'OpenAI 兼容',
    gemini: 'Google Gemini',
    quant: '内置量化引擎'
  };
  return map[provider || ''] || provider || 'AI 模型';
}

/**
 * 导出 CSV（自动带 UTF-8 BOM 以兼容中文 Excel）
 */
export function exportToCSV(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>
): void {
  const escapeCell = (val: string | number | null | undefined) => {
    const str = val === null || val === undefined ? '' : String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => r.map(escapeCell).join(','))
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
