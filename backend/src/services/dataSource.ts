/**
 * 数据源服务
 * 默认接入免积分公开真实 A 股与场内 ETF 行情源（腾讯财经实时行情 + 历史前复权日线 K 线），
 * 同时兼容 Tushare Pro 与本地数据库兜底，内置内存 TTL 缓存。
 */

import axios from 'axios';
import { Op } from 'sequelize';
import logger from '../utils/logger';
import Market from '../models/Market';

const TUSHARE_API_URL = 'http://api.tushare.pro';

export type AssetType = 'stock' | 'etf';

export interface StockMeta {
  code: string;
  tsCode: string;
  name: string;
  sector: string;
  assetType: AssetType;
  basePrice: number;
  volatility: number;
  drift: number;
}

export interface IndexQuote {
  code: string;
  tsCode: string;
  name: string;
  price: number;
  preClose: number;
  change: number;
  changePercent: number;
  tradeDate: string;
  source: 'tencent' | 'tushare' | 'database' | 'simulated';
}

export interface DailyBar {
  stockCode: string;
  stockName: string;
  date: string;
  open: number;
  close: number;
  high: number;
  low: number;
  volume: number;
  amount: number;
  change: number;
  changePercent: number;
}

/**
 * 判断 6 位代码是否为场内 ETF / LOF 基金（免收印花税）
 */
export function isETFCode(code: string): boolean {
  const clean = stripStockSuffix(code.trim().toUpperCase());
  return /^(51|56|58|15|16)\d{4}$/.test(clean);
}

/**
 * 内置 A 股核心股票 + 场内 ETF 基金池（共 18 只高流动性标的，另支持任意自定义 6 位代码）
 */
export const A_SHARE_UNIVERSE: StockMeta[] = [
  // A 股核心个股
  { code: '600519', tsCode: '600519.SH', name: '贵州茅台', sector: '白酒消费', assetType: 'stock', basePrice: 1520, volatility: 0.018, drift: 0.0004 },
  { code: '300750', tsCode: '300750.SZ', name: '宁德时代', sector: '新能源', assetType: 'stock', basePrice: 248, volatility: 0.028, drift: 0.0009 },
  { code: '002594', tsCode: '002594.SZ', name: '比亚迪', sector: '新能源汽车', assetType: 'stock', basePrice: 295, volatility: 0.026, drift: 0.0008 },
  { code: '600036', tsCode: '600036.SH', name: '招商银行', sector: '银行金融', assetType: 'stock', basePrice: 38.5, volatility: 0.015, drift: 0.0005 },
  { code: '601318', tsCode: '601318.SH', name: '中国平安', sector: '保险金融', assetType: 'stock', basePrice: 54.2, volatility: 0.020, drift: 0.0005 },
  { code: '000858', tsCode: '000858.SZ', name: '五粮液', sector: '白酒消费', assetType: 'stock', basePrice: 142, volatility: 0.021, drift: 0.0003 },
  { code: '300760', tsCode: '300760.SZ', name: '迈瑞医疗', sector: '医疗器械', assetType: 'stock', basePrice: 268, volatility: 0.022, drift: 0.0004 },
  { code: '002475', tsCode: '002475.SZ', name: '立讯精密', sector: '消费电子', assetType: 'stock', basePrice: 41.8, volatility: 0.030, drift: 0.0007 },
  { code: '601899', tsCode: '601899.SH', name: '紫金矿业', sector: '有色金属', assetType: 'stock', basePrice: 17.6, volatility: 0.027, drift: 0.0008 },
  { code: '300308', tsCode: '300308.SZ', name: '中际旭创', sector: 'AI算力', assetType: 'stock', basePrice: 138, volatility: 0.038, drift: 0.0012 },
  { code: '688256', tsCode: '688256.SH', name: '寒武纪', sector: 'AI芯片', assetType: 'stock', basePrice: 420, volatility: 0.042, drift: 0.0014 },
  { code: '000001', tsCode: '000001.SZ', name: '平安银行', sector: '银行金融', assetType: 'stock', basePrice: 11.4, volatility: 0.016, drift: 0.0003 },
  // 场内核心 ETF 基金
  { code: '510300', tsCode: '510300.SH', name: '沪深300ETF', sector: '宽基ETF', assetType: 'etf', basePrice: 4.05, volatility: 0.013, drift: 0.0004 },
  { code: '159915', tsCode: '159915.SZ', name: '创业板ETF', sector: '宽基ETF', assetType: 'etf', basePrice: 2.32, volatility: 0.020, drift: 0.0006 },
  { code: '588000', tsCode: '588000.SH', name: '科创50ETF', sector: '科技ETF', assetType: 'etf', basePrice: 1.42, volatility: 0.024, drift: 0.0007 },
  { code: '512480', tsCode: '512480.SH', name: '半导体ETF', sector: '行业ETF', assetType: 'etf', basePrice: 1.12, volatility: 0.028, drift: 0.0008 },
  { code: '512880', tsCode: '512880.SH', name: '证券ETF', sector: '行业ETF', assetType: 'etf', basePrice: 1.18, volatility: 0.025, drift: 0.0005 },
  { code: '518880', tsCode: '518880.SH', name: '黄金ETF', sector: '商品ETF', assetType: 'etf', basePrice: 7.45, volatility: 0.012, drift: 0.0006 }
];

export const UNIVERSE_SCOPE_PRESETS = [
  {
    key: 'all_core',
    label: '全市场核心池（股票 + ETF）',
    codes: A_SHARE_UNIVERSE.map((s) => s.code)
  },
  {
    key: 'stocks_only',
    label: '仅 A 股核心个股（12只）',
    codes: A_SHARE_UNIVERSE.filter((s) => s.assetType === 'stock').map((s) => s.code)
  },
  {
    key: 'etf_only',
    label: '仅场内 ETF 基金（6只）',
    codes: A_SHARE_UNIVERSE.filter((s) => s.assetType === 'etf').map((s) => s.code)
  },
  {
    key: 'tech_ai',
    label: '科技与 AI 成长池',
    codes: ['300308', '688256', '002475', '300750', '588000', '512480', '159915']
  },
  {
    key: 'bluechip_value',
    label: '蓝筹消费与稳健资产池',
    codes: ['600519', '000858', '600036', '601318', '000001', '510300', '518880']
  }
];

export const MARKET_INDICES_META = [
  { key: 'sh', code: '000001', tsCode: '000001.SH', tencentCode: 'sh000001', name: '上证指数', fallbackPrice: 3629.10, fallbackChange: -23.61, fallbackPct: -0.65 },
  { key: 'sz', code: '399001', tsCode: '399001.SZ', tencentCode: 'sz399001', name: '深证成指', fallbackPrice: 10684.36, fallbackChange: -110.74, fallbackPct: -1.03 },
  { key: 'cyb', code: '399006', tsCode: '399006.SZ', tencentCode: 'sz399006', name: '创业板指', fallbackPrice: 2316.96, fallbackChange: -22.35, fallbackPct: -0.96 },
  { key: 'hs300', code: '000300', tsCode: '000300.SH', tencentCode: 'sh000300', name: '沪深300', fallbackPrice: 3989.75, fallbackChange: -27.20, fallbackPct: -0.68 }
] as const;

export const BENCHMARK_CODE = '000001.SH';
export const BENCHMARK_NAME = '上证指数';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}
const memoryCache = new Map<string, CacheEntry<any>>();

function getCached<T>(key: string): T | null {
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    memoryCache.delete(key);
    return null;
  }
  return entry.value as T;
}

function setCached<T>(key: string, value: T, ttlMs: number): void {
  memoryCache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

export function getTushareToken(): string {
  const token = (process.env.TUSHARE_TOKEN || '').trim();
  if (!token || token.startsWith('your-') || token.startsWith('your_')) {
    return '';
  }
  return token;
}

/**
 * 将 6 位股票/ETF代码规范化为 ts_code（自动区分沪/深/北交所及沪深 ETF）
 * - 沪市股票：6 / 9 开头；沪市 ETF：5 开头（51/56/58）
 * - 北交所：4 / 8 开头
 * - 深市股票与深市 ETF（0/2/3/15/16）：.SZ
 */
export function toTsCode(stockCode: string): string {
  const clean = stockCode.trim().toUpperCase();
  if (clean.includes('.')) return clean;
  if (clean.startsWith('6') || clean.startsWith('9') || clean.startsWith('5')) return `${clean}.SH`;
  if (clean.startsWith('4') || clean.startsWith('8')) return `${clean}.BJ`;
  return `${clean}.SZ`;
}

export function toTencentSymbol(codeOrTsCode: string): string {
  const clean = codeOrTsCode.trim().toUpperCase();
  if (clean.startsWith('SH') || clean.startsWith('SZ') || clean.startsWith('BJ')) {
    return clean.toLowerCase();
  }
  const ts = toTsCode(clean);
  const [num, exch] = ts.split('.');
  return `${(exch || 'SZ').toLowerCase()}${num}`;
}

export function stripStockSuffix(tsCode: string): string {
  return tsCode.split('.')[0];
}

export function mapTushareItems(data: { fields?: string[]; items?: any[][] } | null): Record<string, any>[] {
  if (!data || !Array.isArray(data.fields) || !Array.isArray(data.items)) {
    return [];
  }
  const fields = data.fields;
  return data.items.map((row) => {
    const obj: Record<string, any> = {};
    fields.forEach((field, idx) => {
      obj[field] = row[idx];
    });
    return obj;
  });
}

function toCompactDate(date: Date | string): string {
  if (typeof date === 'string') return date.replace(/-/g, '').slice(0, 8);
  return date.toISOString().split('T')[0].replace(/-/g, '');
}

function toIsoDate(compact: string): string {
  const clean = String(compact).replace(/-/g, '');
  if (clean.length >= 8) {
    return `${clean.slice(0, 4)}-${clean.slice(4, 6)}-${clean.slice(6, 8)}`;
  }
  return compact;
}

/**
 * 腾讯财经实时批量行情（免积分、支持 A 股指数、个股与场内 ETF）
 */
export async function fetchTencentRealtimeQuotes(symbols: string[]): Promise<Map<string, any>> {
  const result = new Map<string, any>();
  if (symbols.length === 0) return result;

  const url = `https://qt.gtimg.cn/q=${symbols.join(',')}`;
  const response = await axios.get(url, {
    timeout: 8000,
    responseType: 'arraybuffer',
    headers: { 'User-Agent': 'Mozilla/5.0' }
  });

  const text = new TextDecoder('gbk').decode(response.data);
  for (const line of text.split('\n')) {
    const match = line.match(/v_([a-z0-9]+)="([^"]+)"/i);
    if (!match) continue;
    const sym = match[1].toLowerCase();
    const fields = match[2].split('~');
    if (fields.length < 35) continue;

    const price = Number(fields[3]) || 0;
    const preClose = Number(fields[4]) || price;
    const open = Number(fields[5]) || price;
    const change = Number(fields[31]) || parseFloat((price - preClose).toFixed(3));
    const changePercent =
      Number(fields[32]) || (preClose > 0 ? parseFloat(((change / preClose) * 100).toFixed(2)) : 0);
    const high = Number(fields[33]) || price;
    const low = Number(fields[34]) || price;
    const volume = Math.round(Number(fields[6]) || 0);
    const tradeDate = fields[30] ? toIsoDate(fields[30].slice(0, 8)) : new Date().toISOString().split('T')[0];

    const precision = isETFCode(fields[2]) ? 3 : 2;
    result.set(sym, {
      symbol: sym,
      name: fields[1],
      code: fields[2],
      assetType: isETFCode(fields[2]) ? 'etf' : 'stock',
      price: parseFloat(price.toFixed(precision)),
      preClose: parseFloat(preClose.toFixed(precision)),
      open: parseFloat(open.toFixed(precision)),
      high: parseFloat(high.toFixed(precision)),
      low: parseFloat(low.toFixed(precision)),
      volume,
      change: parseFloat(change.toFixed(precision)),
      changePercent: parseFloat(changePercent.toFixed(2)),
      tradeDate
    });
  }

  return result;
}

/**
 * 批量获取一批 6 位代码的实时行情（用于实时 AI 决策前拉取真实最新价并回写数据库）
 */
export async function fetchRealtimeQuotesForCodes(codes: string[]): Promise<Map<string, DailyBar & { assetType: AssetType }>> {
  const out = new Map<string, DailyBar & { assetType: AssetType }>();
  if (codes.length === 0) return out;

  const uniqueCodes = Array.from(new Set(codes.map((c) => stripStockSuffix(c.trim()))));
  const symbols = uniqueCodes.map((c) => toTencentSymbol(c));

  try {
    const rawMap = await fetchTencentRealtimeQuotes(symbols);
    for (const code of uniqueCodes) {
      const sym = toTencentSymbol(code);
      const q = rawMap.get(sym);
      if (q && q.price > 0) {
        const bar: DailyBar & { assetType: AssetType } = {
          stockCode: code,
          stockName: q.name || code,
          assetType: q.assetType,
          date: q.tradeDate,
          open: q.open,
          close: q.price,
          high: q.high,
          low: q.low,
          volume: q.volume || 0,
          amount: parseFloat(((q.volume || 0) * q.price * 100).toFixed(2)),
          change: q.change,
          changePercent: q.changePercent
        };
        out.set(code, bar);

        // 实时刷新当日 Market 记录（保证持仓盯市与后续 K 线完全最新）
        const [existing, created] = await Market.findOrCreate({
          where: { stockCode: code, date: bar.date },
          defaults: bar
        });
        if (!created && Number(existing.close) !== bar.close) {
          await existing.update({
            stockName: bar.stockName,
            open: bar.open,
            close: bar.close,
            high: bar.high,
            low: bar.low,
            volume: bar.volume,
            amount: bar.amount,
            change: bar.change,
            changePercent: bar.changePercent
          });
        }
      }
    }
  } catch (err) {
    logger.warn('拉取腾讯实时个股/ETF行情失败，将使用数据库最新收盘价:', err);
  }

  return out;
}

/**
 * 查询任意用户输入的 6 位 A 股/ETF 代码的真实名称、实时价格，并立即补齐其历史 K 线
 */
export async function lookupAndSyncSymbol(code: string) {
  const clean = stripStockSuffix(code.trim());
  if (!/^\d{6}$/.test(clean)) {
    throw new Error('请输入有效的 6 位 A 股或场内 ETF 代码（如 600519、510300、159915）');
  }

  const realtimeMap = await fetchRealtimeQuotesForCodes([clean]);
  const quote = realtimeMap.get(clean);
  if (!quote) {
    throw new Error(`未查询到代码 ${clean} 的实时行情，请确认是否为有效沪深/北交所股票或场内 ETF`);
  }

  // 同步近 90 日历史 K 线以便计算 MA5/MA20/RSI14
  const bars = await fetchTencentDailyBars(clean, 90, quote.stockName);
  for (const bar of bars) {
    await Market.findOrCreate({
      where: { stockCode: bar.stockCode, date: bar.date },
      defaults: bar
    });
  }

  return {
    code: clean,
    tsCode: toTsCode(clean),
    name: quote.stockName,
    assetType: quote.assetType,
    price: quote.close,
    change: quote.change,
    changePercent: quote.changePercent,
    date: quote.date,
    syncedBars: bars.length
  };
}

/**
 * 腾讯财经历史日线前复权 K 线（支持个股、场内 ETF 与大盘指数）
 */
export async function fetchTencentDailyBars(
  codeOrTsCode: string,
  days: number = 90,
  stockNameOverride?: string
): Promise<DailyBar[]> {
  const tencentSym = toTencentSymbol(codeOrTsCode);
  const isIndex =
    codeOrTsCode.includes('.') &&
    (codeOrTsCode.startsWith('000001.SH') ||
      codeOrTsCode.startsWith('399') ||
      codeOrTsCode.startsWith('000300.SH'));
  const storeCode = isIndex ? codeOrTsCode.toUpperCase() : stripStockSuffix(codeOrTsCode);
  const meta = A_SHARE_UNIVERSE.find((s) => s.code === storeCode);
  const stockName = stockNameOverride || (isIndex ? BENCHMARK_NAME : meta?.name || storeCode);
  const precision = !isIndex && isETFCode(storeCode) ? 3 : 2;

  const cacheKey = `tencent:kline:${tencentSym}:${days}`;
  const cached = getCached<DailyBar[]>(cacheKey);
  if (cached) return cached;

  const endpoints = [
    `http://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${tencentSym},day,,,${days},qfq`,
    `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${tencentSym},day,,,${days},qfq`
  ];

  let rawBars: any[] | null = null;
  for (const url of endpoints) {
    try {
      const resp = await axios.get(url, {
        timeout: 8000,
        headers: { 'User-Agent': 'Mozilla/5.0' }
      });
      const node = resp.data?.data?.[tencentSym];
      const bars = node?.qfqday || node?.day;
      if (Array.isArray(bars) && bars.length > 0) {
        rawBars = bars;
        break;
      }
    } catch {
      // retry next endpoint
    }
  }

  if (!rawBars || rawBars.length === 0) return [];

  const bars: DailyBar[] = [];
  let prevClose = 0;

  for (const row of rawBars) {
    const date = String(row[0]);
    const open = parseFloat((Number(row[1]) || 0).toFixed(precision));
    const close = parseFloat((Number(row[2]) || 0).toFixed(precision));
    const high = parseFloat((Number(row[3]) || close).toFixed(precision));
    const low = parseFloat((Number(row[4]) || close).toFixed(precision));
    const volume = Math.round(Number(row[5]) || 0);
    if (close <= 0) continue;

    const base = prevClose > 0 ? prevClose : open || close;
    const change = parseFloat((close - base).toFixed(precision));
    const changePercent = base > 0 ? parseFloat(((change / base) * 100).toFixed(2)) : 0;
    prevClose = close;

    bars.push({
      stockCode: storeCode,
      stockName,
      date,
      open,
      close,
      high,
      low,
      volume,
      amount: parseFloat((volume * close * 100).toFixed(2)),
      change,
      changePercent
    });
  }

  setCached(cacheKey, bars, 10 * 60 * 1000);
  return bars;
}

const callTushareAPI = async (
  apiName: string,
  params: Record<string, any>,
  fields?: string
): Promise<{ fields: string[]; items: any[][] } | null> => {
  const token = getTushareToken();
  if (!token) return null;

  try {
    const response = await axios.post(
      TUSHARE_API_URL,
      { api_name: apiName, token, params, ...(fields ? { fields } : {}) },
      { timeout: 10000 }
    );
    if (response.data && response.data.code === 0 && response.data.data) {
      return response.data.data;
    }
    return null;
  } catch {
    return null;
  }
};

export const getStockList = async (): Promise<Record<string, any>[]> => {
  return A_SHARE_UNIVERSE.map((s) => ({
    ts_code: s.tsCode,
    symbol: s.code,
    name: s.name,
    industry: s.sector,
    assetType: s.assetType
  }));
};

export const getMarketData = async (
  stockCode: string,
  startDate: string,
  endDate: string
): Promise<DailyBar[]> => {
  const tencentBars = await fetchTencentDailyBars(stockCode, 120);
  if (tencentBars.length > 0) {
    return tencentBars.filter((b) => b.date >= startDate && b.date <= endDate);
  }

  const tsCode = toTsCode(stockCode);
  const result = await callTushareAPI('daily', {
    ts_code: tsCode,
    start_date: toCompactDate(startDate),
    end_date: toCompactDate(endDate)
  });

  const rows = mapTushareItems(result);
  const meta = A_SHARE_UNIVERSE.find((s) => s.code === stripStockSuffix(tsCode));
  return rows
    .map((r) => ({
      stockCode: stripStockSuffix(String(r.ts_code || tsCode)),
      stockName: meta?.name || stripStockSuffix(tsCode),
      date: toIsoDate(String(r.trade_date)),
      open: Number(r.open) || 0,
      close: Number(r.close) || 0,
      high: Number(r.high) || 0,
      low: Number(r.low) || 0,
      volume: Math.round(Number(r.vol) || 0),
      amount: Number(r.amount) || 0,
      change: Number(r.change) || 0,
      changePercent: Number(r.pct_chg) || 0
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
};

export const getAllMarketIndices = async (): Promise<Record<string, IndexQuote>> => {
  const cacheKey = 'indices:all';
  const cached = getCached<Record<string, IndexQuote>>(cacheKey);
  if (cached) return cached;

  const map: Record<string, IndexQuote> = {};

  try {
    const tencentQuotes = await fetchTencentRealtimeQuotes(
      MARKET_INDICES_META.map((m) => m.tencentCode)
    );
    for (const meta of MARKET_INDICES_META) {
      const q = tencentQuotes.get(meta.tencentCode);
      if (q && q.price > 0) {
        map[meta.key] = {
          code: meta.code,
          tsCode: meta.tsCode,
          name: meta.name,
          price: q.price,
          preClose: q.preClose,
          change: q.change,
          changePercent: q.changePercent,
          tradeDate: q.tradeDate,
          source: 'tencent'
        };
      }
    }
  } catch {
    logger.warn('腾讯实时指数接口暂不可用，切换备选数据源');
  }

  const today = new Date().toISOString().split('T')[0];
  for (const meta of MARKET_INDICES_META) {
    if (map[meta.key]) continue;
    try {
      const dbRow = await Market.findOne({
        where: { stockCode: meta.tsCode },
        order: [['date', 'DESC']]
      });
      if (dbRow) {
        const price = Number(dbRow.close);
        const change = Number(dbRow.change);
        map[meta.key] = {
          code: meta.code,
          tsCode: meta.tsCode,
          name: meta.name,
          price: parseFloat(price.toFixed(2)),
          preClose: parseFloat((price - change).toFixed(2)),
          change: parseFloat(change.toFixed(2)),
          changePercent: parseFloat(Number(dbRow.changePercent).toFixed(2)),
          tradeDate: String(dbRow.date),
          source: 'database'
        };
        continue;
      }
    } catch {
      // ignore
    }

    map[meta.key] = {
      code: meta.code,
      tsCode: meta.tsCode,
      name: meta.name,
      price: meta.fallbackPrice,
      preClose: parseFloat((meta.fallbackPrice - meta.fallbackChange).toFixed(2)),
      change: meta.fallbackChange,
      changePercent: meta.fallbackPct,
      tradeDate: today,
      source: 'simulated'
    };
  }

  setCached(cacheKey, map, 30 * 1000);
  return map;
};

export const syncMarketData = async (
  stockCodes: string[] = A_SHARE_UNIVERSE.map((s) => s.code),
  lookbackDays: number = 90
): Promise<number> => {
  let syncedCount = 0;

  const idxBars = await fetchTencentDailyBars(BENCHMARK_CODE, lookbackDays, BENCHMARK_NAME);
  for (const bar of idxBars) {
    const [row, created] = await Market.findOrCreate({
      where: { stockCode: BENCHMARK_CODE, date: bar.date },
      defaults: { ...bar, stockCode: BENCHMARK_CODE, stockName: BENCHMARK_NAME }
    });
    if (created) {
      syncedCount++;
    } else if (Number(row.close) !== bar.close) {
      await row.update({
        open: bar.open,
        close: bar.close,
        high: bar.high,
        low: bar.low,
        volume: bar.volume,
        amount: bar.amount,
        change: bar.change,
        changePercent: bar.changePercent
      });
    }
  }

  const batchSize = 4;
  for (let i = 0; i < stockCodes.length; i += batchSize) {
    const batch = stockCodes.slice(i, i + batchSize);
    const batchResults = await Promise.all(
      batch.map(async (code) => {
        const meta = A_SHARE_UNIVERSE.find((s) => s.code === code);
        const bars = await fetchTencentDailyBars(code, lookbackDays, meta?.name || code);
        return { code, bars };
      })
    );

    for (const { bars } of batchResults) {
      for (const bar of bars) {
        const [row, created] = await Market.findOrCreate({
          where: { stockCode: bar.stockCode, date: bar.date },
          defaults: bar
        });
        if (created) {
          syncedCount++;
        } else if (Number(row.close) !== bar.close) {
          await row.update({
            open: bar.open,
            close: bar.close,
            high: bar.high,
            low: bar.low,
            volume: bar.volume,
            amount: bar.amount,
            change: bar.change,
            changePercent: bar.changePercent
          });
        }
      }
    }
  }

  logger.info(`真实 A 股/ETF 日线行情同步完成（腾讯公开源），新增 ${syncedCount} 条记录`);
  return syncedCount;
};

export const getLatestStockQuotes = async (stockCodes?: string[]): Promise<Array<DailyBar & { assetType: AssetType; sector?: string }>> => {
  const codes = stockCodes && stockCodes.length > 0 ? stockCodes : A_SHARE_UNIVERSE.map((s) => s.code);
  const rows = await Market.findAll({
    where: { stockCode: { [Op.in]: codes } },
    order: [['date', 'DESC']]
  });

  const latestByCode = new Map<string, DailyBar & { assetType: AssetType; sector?: string }>();
  for (const row of rows) {
    if (!latestByCode.has(row.stockCode)) {
      const meta = A_SHARE_UNIVERSE.find((s) => s.code === row.stockCode);
      latestByCode.set(row.stockCode, {
        stockCode: row.stockCode,
        stockName: row.stockName || meta?.name || row.stockCode,
        assetType: meta?.assetType || (isETFCode(row.stockCode) ? 'etf' : 'stock'),
        sector: meta?.sector,
        date: String(row.date),
        open: Number(row.open),
        close: Number(row.close),
        high: Number(row.high),
        low: Number(row.low),
        volume: Number(row.volume),
        amount: Number(row.amount),
        change: Number(row.change),
        changePercent: Number(row.changePercent)
      });
    }
  }

  return Array.from(latestByCode.values());
};

export const getBenchmarkSeries = async (
  startDate?: string,
  endDate?: string
): Promise<Array<{ date: string; close: number; nav: number; changePercent: number }>> => {
  const where: any = { stockCode: BENCHMARK_CODE };
  if (startDate || endDate) {
    where.date = {};
    if (startDate) where.date[Op.gte] = startDate;
    if (endDate) where.date[Op.lte] = endDate;
  }

  const rows = await Market.findAll({
    where,
    order: [['date', 'ASC']]
  });

  if (rows.length === 0) return [];
  const baseClose = Number(rows[0].close) || 1;

  return rows.map((r) => {
    const close = Number(r.close);
    return {
      date: String(r.date),
      close: parseFloat(close.toFixed(2)),
      nav: parseFloat((close / baseClose).toFixed(4)),
      changePercent: parseFloat(Number(r.changePercent).toFixed(2))
    };
  });
};
