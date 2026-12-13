import { Popover, Tag, Empty } from 'antd';
import type { ArenaModelCard, DecisionMatrix, DecisionMatrixCell } from '../types/arena';

interface DecisionComparisonMatrixProps {
  matrix: DecisionMatrix;
  models: ArenaModelCard[];
  selectionMode: 'fixed' | 'universe';
}

function isETF(code: string) {
  return /^(51|56|58|15|16)\d{4}$/.test(code);
}

function DecisionCell({ cell, modelName }: { cell?: DecisionMatrixCell; modelName: string }) {
  if (!cell) {
    return (
      <div className="matrix-cell-empty">
        <span>未选中</span>
      </div>
    );
  }

  const badgeClass =
    cell.action === 'buy'
      ? 'pill-up'
      : cell.action === 'sell'
        ? 'pill-down'
        : 'pill-neutral';
  const actionLabel = cell.action === 'buy' ? '买入' : cell.action === 'sell' ? '卖出' : '观望';

  const popoverContent = (
    <div style={{ maxWidth: 320, fontSize: 12.5, lineHeight: 1.6 }}>
      <div style={{ fontWeight: 700, marginBottom: 6 }}>
        {modelName} · {actionLabel}（信心 {cell.confidence}%）
      </div>
      <div style={{ color: '#334155', marginBottom: 8 }}>{cell.reasoning}</div>
      <div style={{ fontSize: 11, color: '#64748b', display: 'flex', justifyContent: 'space-between', gap: 10 }}>
        <span>来源：{cell.source === 'llm' ? '真实大模型' : '本地量化演示'}</span>
        <span>{cell.executionNote}</span>
      </div>
    </div>
  );

  return (
    <Popover content={popoverContent} trigger="hover" placement="top">
      <div className="matrix-cell-filled">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
          <span className={`pill-badge ${badgeClass}`}>{actionLabel}</span>
          <span className="mono-num" style={{ fontSize: 11, fontWeight: 700, color: '#334155' }}>
            {cell.confidence}%
          </span>
        </div>
        <div className="matrix-cell-sub">
          <span className="mono-num">
            {cell.targetPrice ? `目标 ¥${cell.targetPrice}` : cell.executed ? '已成交' : '观望'}
          </span>
          <span className={cell.source === 'llm' ? 'src-llm-tag' : 'src-demo-tag'}>
            {cell.source === 'llm' ? 'LLM' : '演示'}
          </span>
        </div>
      </div>
    </Popover>
  );
}

export default function DecisionComparisonMatrix({
  matrix,
  models,
  selectionMode
}: DecisionComparisonMatrixProps) {
  return (
    <div className="terminal-panel" style={{ overflow: 'hidden' }}>
      <div className="terminal-panel-header" style={{ flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 14, fontWeight: 800 }}>
            同策略多模型决策对比矩阵
          </span>
          <Tag color={selectionMode === 'fixed' ? 'blue' : 'purple'} style={{ margin: 0 }}>
            {selectionMode === 'fixed' ? '模式一：同标的择时对比' : '模式二：同范围自主选股对比'}
          </Tag>
          {matrix.date && (
            <span className="mono-num" style={{ fontSize: 12, color: '#64748b' }}>
              最近决策日：{matrix.date}
            </span>
          )}
        </div>
        <span style={{ fontSize: 11.5, color: '#64748b' }}>
          悬停任意单元格查看该模型的完整中文推理逻辑与成交结果
        </span>
      </div>

      {matrix.rows.length === 0 ? (
        <div style={{ padding: 28 }}>
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="暂无本轮决策对比记录，点击右上角「触发实时 AI 交易」即可生成"
          />
        </div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table className="decision-matrix-table">
            <thead>
              <tr>
                <th style={{ minWidth: 160 }}>股票 / 场内 ETF</th>
                <th style={{ minWidth: 110 }}>共识 / 分歧</th>
                {models.map((m) => (
                  <th key={m.id} style={{ minWidth: 145 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: '50%',
                          background: m.color,
                          flexShrink: 0
                        }}
                      />
                      <span>{m.name}</span>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {matrix.rows.map((row) => (
                <tr key={row.stockCode}>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <strong style={{ color: '#0f172a' }}>{row.stockName}</strong>
                      {isETF(row.stockCode) && (
                        <Tag color="cyan" style={{ margin: 0, fontSize: 10, padding: '0 4px' }}>
                          ETF
                        </Tag>
                      )}
                    </div>
                    <div className="mono-num" style={{ fontSize: 11, color: '#64748b' }}>
                      {row.stockCode}
                    </div>
                  </td>
                  <td>
                    <Tag
                      color={
                        row.consensus === '多空激烈分歧'
                          ? 'volcano'
                          : row.divergent
                            ? 'gold'
                            : row.buys > 0
                              ? 'red'
                              : row.sells > 0
                                ? 'green'
                                : 'default'
                      }
                      style={{ margin: 0, fontWeight: 600 }}
                    >
                      {row.consensus}
                    </Tag>
                    <div className="mono-num" style={{ fontSize: 11, color: '#64748b', marginTop: 3 }}>
                      买{row.buys} · 卖{row.sells} · 观{row.holds}
                    </div>
                  </td>
                  {models.map((m) => (
                    <td key={m.id}>
                      <DecisionCell cell={row.byModel[m.id]} modelName={m.name} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
