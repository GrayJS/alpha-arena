import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Select, Button, Empty, Tag } from 'antd';
import { DownloadOutlined, CheckCircleOutlined, ClockCircleOutlined } from '@ant-design/icons';
import type { ArenaModelCard, DecisionLogItem, PositionItem, TradeItem } from '../types/arena';
import {
  exportToCSV,
  formatCNY,
  formatSignedCNY,
  formatSignedPct,
  getPnLColor,
  getProviderLabel
} from '../utils/format';

type FeedTabKey = 'trades' | 'chat' | 'positions' | 'rules';

interface LiveFeedPanelProps {
  models: ArenaModelCard[];
  trades: TradeItem[];
  decisions: DecisionLogItem[];
  positions: PositionItem[];
  selectedModelFilter: number | 'all';
  onSelectModelFilter: (id: number | 'all') => void;
}

const TABS: Array<{ key: FeedTabKey; label: string }> = [
  { key: 'trades', label: '成交明细' },
  { key: 'chat', label: 'ModelChat' },
  { key: 'positions', label: '当前持仓' },
  { key: 'rules', label: '竞技规则' }
];

export default function LiveFeedPanel({
  models,
  trades,
  decisions,
  positions,
  selectedModelFilter,
  onSelectModelFilter
}: LiveFeedPanelProps) {
  const [activeTab, setActiveTab] = useState<FeedTabKey>('trades');
  const [actionFilter, setActionFilter] = useState<'all' | 'buy' | 'sell'>('all');

  const tabBarRef = useRef<HTMLDivElement>(null);
  const tabBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [tabIndicator, setTabIndicator] = useState({ left: 0, width: 0 });

  useLayoutEffect(() => {
    const btn = tabBtnRefs.current[activeTab];
    if (btn) {
      setTabIndicator({ left: btn.offsetLeft, width: btn.offsetWidth });
    }
  }, [activeTab]);

  const filteredTrades = useMemo(() => {
    return trades.filter((t) => {
      if (selectedModelFilter !== 'all' && t.modelId !== selectedModelFilter) return false;
      if (actionFilter !== 'all' && t.action !== actionFilter) return false;
      return true;
    });
  }, [trades, selectedModelFilter, actionFilter]);

  const filteredDecisions = useMemo(() => {
    return decisions.filter((d) => {
      if (selectedModelFilter !== 'all' && d.modelId !== selectedModelFilter) return false;
      return true;
    });
  }, [decisions, selectedModelFilter]);

  const filteredPositions = useMemo(() => {
    return positions.filter((p) => {
      if (selectedModelFilter !== 'all' && p.modelId !== selectedModelFilter) return false;
      return true;
    });
  }, [positions, selectedModelFilter]);

  const handleExportTrades = () => {
    exportToCSV(
      `alpha-arena-trades-${new Date().toISOString().split('T')[0]}.csv`,
      ['日期', '模型', '股票代码', '股票名称', '方向', '成交价', '股数', '成交额', '手续费', '净盈亏', '持仓天数'],
      filteredTrades.map((t) => [
        t.date,
        t.modelName,
        t.stockCode,
        t.stockName,
        t.action === 'buy' ? '买入' : '卖出',
        t.price.toFixed(2),
        t.volume,
        t.amount.toFixed(2),
        t.totalFee.toFixed(2),
        t.pnl !== null ? t.pnl.toFixed(2) : '',
        t.holdingDays ?? ''
      ])
    );
  };

  return (
    <aside className="feed-panel terminal-panel">
      {/* 组内滑动 Tab 栏 */}
      <div className="feed-tabs" ref={tabBarRef} role="tablist">
        {TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.key}
            ref={(el) => {
              tabBtnRefs.current[tab.key] = el;
            }}
            className={`feed-tab-btn ${activeTab === tab.key ? 'active' : ''}`}
            onClick={() => setActiveTab(tab.key)}
          >
            {tab.label}
          </button>
        ))}
        <span
          className="feed-tab-indicator"
          style={{
            transform: `translateX(${tabIndicator.left}px)`,
            width: tabIndicator.width
          }}
        />
      </div>

      {/* 筛选栏（竞技规则页隐藏） */}
      {activeTab !== 'rules' && (
        <div className="feed-filter-bar">
          <Select
            size="small"
            value={selectedModelFilter}
            onChange={(val) => onSelectModelFilter(val)}
            style={{ flex: 1, minWidth: 140 }}
            options={[
              { value: 'all', label: '全部 AI 模型' },
              ...models.map((m) => ({
                value: m.id,
                label: m.name
              }))
            ]}
          />
          {activeTab === 'trades' && (
            <>
              <Select
                size="small"
                value={actionFilter}
                onChange={(val) => setActionFilter(val)}
                style={{ width: 82 }}
                options={[
                  { value: 'all', label: '全部' },
                  { value: 'buy', label: '买入' },
                  { value: 'sell', label: '卖出' }
                ]}
              />
              <Button
                size="small"
                icon={<DownloadOutlined />}
                onClick={handleExportTrades}
                title="导出 CSV"
              >
                CSV
              </Button>
            </>
          )}
          {activeTab !== 'trades' && (
            <span className="feed-count mono-num">
              {activeTab === 'chat'
                ? `${filteredDecisions.length} 条记录`
                : `${filteredPositions.length} 笔持仓`}
            </span>
          )}
        </div>
      )}

      {/* 内容区 */}
      <div className="feed-body terminal-scroll">
        {activeTab === 'trades' && (
          <>
            {filteredTrades.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无符合条件的成交记录" />
            ) : (
              filteredTrades.map((t) => (
                <div className="feed-card" key={t.id}>
                  <div className="feed-card-head">
                    <div className="feed-model-meta">
                      <span
                        className="feed-dot"
                        style={{ background: t.modelColor || '#2563eb' }}
                      />
                      <span className="feed-model-name">{t.modelName}</span>
                      <span
                        className={`pill-badge ${t.action === 'buy' ? 'pill-up' : 'pill-down'}`}
                      >
                        {t.action === 'buy' ? '买入' : '卖出'}
                      </span>
                    </div>
                    <span className="feed-date mono-num">{t.date}</span>
                  </div>

                  <div className="feed-stock-line">
                    <span className="feed-stock-name">{t.stockName}</span>
                    <span className="feed-stock-code mono-num">{t.stockCode}</span>
                  </div>

                  <div className="feed-kv-grid mono-num">
                    <span>成交价: ¥{t.price.toFixed(2)}</span>
                    <span>数量: {t.volume.toLocaleString()} 股</span>
                    <span>成交额: {formatCNY(t.amount, 0)}</span>
                    <span>费用: ¥{t.totalFee.toFixed(2)}</span>
                  </div>

                  {t.action === 'sell' && t.pnl !== null && (
                    <div className="feed-pnl-row mono-num">
                      <span>
                        净盈亏:{' '}
                        <strong style={{ color: getPnLColor(t.pnl) }}>
                          {formatSignedCNY(t.pnl)}
                          {t.pnlPercent !== null ? ` (${formatSignedPct(t.pnlPercent)})` : ''}
                        </strong>
                      </span>
                      {t.holdingDays ? (
                        <span className="feed-holding-days">持仓 {t.holdingDays} 天</span>
                      ) : null}
                    </div>
                  )}
                </div>
              ))
            )}
          </>
        )}

        {activeTab === 'chat' && (
          <>
            {filteredDecisions.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无 ModelChat 决策日志" />
            ) : (
              filteredDecisions.map((d) => (
                <div className="feed-card" key={d.id}>
                  <div className="feed-card-head">
                    <div className="feed-model-meta">
                      <span className="feed-dot" style={{ background: d.modelColor }} />
                      <span className="feed-model-name">{d.modelName}</span>
                    </div>
                    <span className="feed-date mono-num">{d.date}</span>
                  </div>

                  <div className="chat-signal-row">
                    <span className="feed-stock-name">
                      {d.stockName} <span className="feed-stock-code mono-num">{d.stockCode}</span>
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Tag
                        color={d.action === 'buy' ? 'red' : d.action === 'sell' ? 'green' : 'default'}
                        style={{ margin: 0, fontWeight: 700, fontSize: 11 }}
                      >
                        {d.action === 'buy' ? '买入' : d.action === 'sell' ? '卖出' : '观望'}
                      </Tag>
                      <span className="mono-num chat-conf">信心 {d.confidence}%</span>
                    </div>
                  </div>

                  <p className="chat-reasoning">{d.reasoning}</p>

                  <div className="chat-footer">
                    <span className="chat-source-tag">
                      {d.source === 'llm' ? `真实 LLM · ${getProviderLabel(d.provider)}` : '演示引擎'}
                      {d.selectionMode ? ` · ${d.selectionMode === 'fixed' ? '指定标的' : '范围自选'}` : ''}
                    </span>
                    <span
                      className="chat-exec-note"
                      style={{ color: d.executed ? '#067647' : '#64748b' }}
                    >
                      {d.executed ? <CheckCircleOutlined /> : <ClockCircleOutlined />}{' '}
                      {d.executionNote || (d.executed ? '已撮合成交' : '未成交')}
                    </span>
                  </div>
                </div>
              ))
            )}
          </>
        )}

        {activeTab === 'positions' && (
          <>
            {filteredPositions.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="当前空仓，无持仓记录" />
            ) : (
              filteredPositions.map((p) => (
                <div className="feed-card" key={p.id}>
                  <div className="feed-card-head">
                    <div className="feed-model-meta">
                      <span className="feed-dot" style={{ background: p.modelColor }} />
                      <span className="feed-model-name">{p.modelName}</span>
                    </div>
                    <span
                      className="mono-num"
                      style={{ fontWeight: 700, fontSize: 12, color: getPnLColor(p.unrealizedPnl) }}
                    >
                      {formatSignedPct(p.unrealizedPnlPercent)}
                    </span>
                  </div>

                  <div className="feed-stock-line">
                    <span className="feed-stock-name">{p.stockName}</span>
                    <span className="feed-stock-code mono-num">{p.stockCode}</span>
                    <span className="pos-t1-tag mono-num">
                      持 {p.volume} / 可卖 {p.availableVolume}
                    </span>
                  </div>

                  <div className="feed-kv-grid mono-num">
                    <span>成本: ¥{p.avgCost.toFixed(2)}</span>
                    <span>现价: ¥{p.currentPrice.toFixed(2)}</span>
                    <span>市值: {formatCNY(p.marketValue, 0)}</span>
                    <span style={{ color: getPnLColor(p.unrealizedPnl), fontWeight: 600 }}>
                      浮盈: {formatSignedCNY(p.unrealizedPnl)}
                    </span>
                  </div>
                </div>
              ))
            )}
          </>
        )}

        {activeTab === 'rules' && (
          <div className="rules-readme">
            <h4>README.md — ALPHA ARENA · A股版规则</h4>
            <p>
              本平台让多款主流 AI 大模型与自定义策略在统一的 A 股行情与资金约束下同场竞技，实时公开所有持仓、成交、费用与推理日志。
            </p>
            <ul>
              <li>
                <strong>同策略控制变量</strong>：所有参赛大模型共用同一份 <code>System Prompt</code>、初始资金、仓位上限与止盈止损纪律，唯一差异在于底层大模型本身。
              </li>
              <li>
                <strong>双交易模式</strong>：支持「模式一：指定股票/ETF 一致交易」与「模式二：给定范围自主选股」，均基于实时行情进行实时判断与决策。
              </li>
              <li>
                <strong>A 股 &amp; ETF 规则</strong>：严格执行 T+1（当日买入次日可卖）、<code>100 股/份</code> 整数手；佣金万 <code>2.5</code>（最低 <code>¥5</code>），股票卖出印花税万 <code>5</code>，<strong>场内 ETF 免征印花税</strong>。
              </li>
              <li>
                <strong>盯市与 Alpha</strong>：按最新真实价格盯市结算净值，与 <code>上证指数 Buy &amp; Hold</code> 实时对比超额 Alpha 与年化夏普比率。
              </li>
            </ul>
          </div>
        )}
      </div>
    </aside>
  );
}
