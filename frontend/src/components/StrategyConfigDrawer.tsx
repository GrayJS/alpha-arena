import { useEffect, useState } from 'react';
import {
  Drawer,
  Form,
  Input,
  InputNumber,
  Select,
  Switch,
  Radio,
  Button,
  Space,
  Tag,
  Divider,
  Spin,
  Popconfirm,
  message
} from 'antd';
import {
  AimOutlined,
  CompassOutlined,
  PlusOutlined,
  ReloadOutlined,
  SaveOutlined,
  ThunderboltOutlined
} from '@ant-design/icons';
import {
  getUnifiedStrategy,
  lookupSymbol,
  resetArenaWithStrategy,
  updateUnifiedStrategy
} from '../services/arenaService';
import type {
  CatalogInstrument,
  SelectionMode,
  StrategyPreset,
  UnifiedStrategy,
  UniverseScopePreset
} from '../types/arena';

interface StrategyConfigDrawerProps {
  open: boolean;
  onClose: () => void;
  onUpdated: () => Promise<void> | void;
}

export default function StrategyConfigDrawer({
  open,
  onClose,
  onUpdated
}: StrategyConfigDrawerProps) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [addingCode, setAddingCode] = useState(false);

  const [presets, setPresets] = useState<StrategyPreset[]>([]);
  const [scopePresets, setScopePresets] = useState<UniverseScopePreset[]>([]);
  const [catalog, setCatalog] = useState<CatalogInstrument[]>([]);

  const [selectionMode, setSelectionMode] = useState<SelectionMode>('fixed');
  const [triggerMode, setTriggerMode] = useState<'hybrid' | 'interval' | 'alert' | 'manual'>('hybrid');
  const [fixedSymbols, setFixedSymbols] = useState<string[]>([]);
  const [stockPool, setStockPool] = useState<string[]>([]);
  const [scopeLabel, setScopeLabel] = useState<string>('全市场核心池（股票 + ETF）');
  const [customCodeInput, setCustomCodeInput] = useState<string>('');
  const [form] = Form.useForm();

  useEffect(() => {
    if (!open) return;
    const load = async () => {
      try {
        setLoading(true);
        const data = await getUnifiedStrategy();
        setPresets(data.presets || []);
        setScopePresets(data.scopePresets || []);
        setCatalog(data.catalog || []);

        const s = data.strategy;
        setSelectionMode(s.selectionMode);
        setTriggerMode(s.triggerMode || 'hybrid');
        setFixedSymbols(s.fixedSymbols || []);
        setStockPool(s.stockPool || []);
        setScopeLabel(s.universeScopeLabel || '全市场核心池（股票 + ETF）');
        form.setFieldsValue({
          name: s.name,
          description: s.description,
          systemPrompt: s.systemPrompt,
          riskProfile: s.riskProfile,
          initialCapital: s.initialCapital,
          maxSingleWeightPct: Math.round(s.maxSingleWeight * 100),
          maxPositions: s.maxPositions,
          cashBufferPct: Math.round(s.cashBuffer * 100),
          stopLossPct: s.stopLossPct,
          takeProfitPct: s.takeProfitPct,
          stocksPerRound: s.stocksPerRound,
          monitorEnabled: s.monitorEnabled,
          monitorIntervalSec: s.monitorIntervalSec,
          tradingHoursOnly: s.tradingHoursOnly,
          decisionIntervalMin: s.decisionIntervalMin,
          alertPriceChangePct: s.alertPriceChangePct,
          alertTriggerOnStopTake: s.alertTriggerOnStopTake,
          alertCooldownMin: s.alertCooldownMin,
          autoUseStrictLLM: s.autoUseStrictLLM
        });
      } catch (err: any) {
        message.error(err?.message || '加载统一策略失败');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [open, form]);

  const applyStrategyPreset = (presetKey: string) => {
    const p = presets.find((item) => item.key === presetKey);
    if (!p) return;
    form.setFieldsValue({
      name: p.name,
      description: p.description,
      systemPrompt: p.systemPrompt,
      riskProfile: p.riskProfile,
      initialCapital: p.initialCapital,
      maxSingleWeightPct: Math.round(p.maxSingleWeight * 100),
      maxPositions: p.maxPositions,
      cashBufferPct: Math.round(p.cashBuffer * 100),
      stopLossPct: p.stopLossPct,
      takeProfitPct: p.takeProfitPct,
      stocksPerRound: p.stocksPerRound
    });
    message.info(`已载入模板「${p.name}」`);
  };

  const applyScopePreset = (scopeKey: string) => {
    const sc = scopePresets.find((s) => s.key === scopeKey);
    if (!sc) return;
    setStockPool(sc.codes);
    setScopeLabel(sc.label);
  };

  const handleLookupAndAdd = async () => {
    const code = customCodeInput.trim();
    if (!code) return;
    try {
      setAddingCode(true);
      const res = await lookupSymbol(code);
      const info = res.data;
      setCatalog((prev) => {
        if (prev.some((c) => c.code === info.code)) return prev;
        return [
          {
            code: info.code,
            name: info.name,
            assetType: info.assetType,
            sector: info.assetType === 'etf' ? '自定义ETF' : '自定义个股',
            price: info.price,
            changePercent: info.changePercent,
            date: info.date
          },
          ...prev
        ];
      });
      if (selectionMode === 'fixed') {
        setFixedSymbols((prev) => Array.from(new Set([...prev, info.code])));
      } else {
        setStockPool((prev) => Array.from(new Set([...prev, info.code])));
        setScopeLabel('自定义候选范围');
      }
      setCustomCodeInput('');
      message.success(res.message || `已添加 ${info.name}(${info.code})`);
    } catch (err: any) {
      message.error(err?.message || '查询股票/ETF 代码失败');
    } finally {
      setAddingCode(false);
    }
  };

  const buildPayload = async (): Promise<Partial<UnifiedStrategy>> => {
    const values = await form.validateFields();
    if (selectionMode === 'fixed' && fixedSymbols.length === 0) {
      throw new Error('模式一下请至少选择 1 只股票或 ETF 基金');
    }
    if (selectionMode === 'universe' && stockPool.length < 2) {
      throw new Error('模式二下候选范围请至少包含 2 只股票或 ETF 基金');
    }
    return {
      name: values.name,
      description: values.description || '',
      selectionMode,
      systemPrompt: values.systemPrompt,
      riskProfile: values.riskProfile,
      initialCapital: values.initialCapital,
      maxSingleWeight: (values.maxSingleWeightPct || 30) / 100,
      maxPositions: values.maxPositions,
      cashBuffer: (values.cashBufferPct || 10) / 100,
      stopLossPct: values.stopLossPct,
      takeProfitPct: values.takeProfitPct,
      stocksPerRound: values.stocksPerRound,
      fixedSymbols,
      stockPool,
      universeScopeLabel: scopeLabel,
      monitorEnabled: values.monitorEnabled,
      monitorIntervalSec: values.monitorIntervalSec,
      tradingHoursOnly: values.tradingHoursOnly,
      triggerMode,
      decisionIntervalMin: values.decisionIntervalMin,
      alertPriceChangePct: values.alertPriceChangePct,
      alertTriggerOnStopTake: values.alertTriggerOnStopTake,
      alertCooldownMin: values.alertCooldownMin,
      autoUseStrictLLM: values.autoUseStrictLLM
    };
  };

  const handleSave = async () => {
    try {
      setSaving(true);
      const payload = await buildPayload();
      const res = await updateUnifiedStrategy(payload);
      message.success(res.message || '全局统一策略已保存');
      await onUpdated();
      onClose();
    } catch (err: any) {
      if (err?.errorFields) return;
      message.error(err?.message || '保存策略失败');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAndReset = async (resetMode: 'clean' | 'demo_replay') => {
    try {
      setResetting(true);
      const payload = await buildPayload();
      await updateUnifiedStrategy(payload);
      const res = await resetArenaWithStrategy(resetMode);
      message.success(res.message || '已按新策略重置竞技场');
      await onUpdated();
      onClose();
    } catch (err: any) {
      if (err?.errorFields) return;
      message.error(err?.message || '重置失败');
    } finally {
      setResetting(false);
    }
  };

  const catalogOptions = catalog.map((item) => ({
    value: item.code,
    label: `${item.name} (${item.code}) · ${item.assetType === 'etf' ? 'ETF' : '股票'}${
      item.price ? ` · ¥${item.price}` : ''
    }`
  }));

  return (
    <Drawer
      title="全局统一策略 & 交易标的模式配置"
      open={open}
      onClose={onClose}
      width={680}
      extra={
        <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={handleSave}>
          保存策略
        </Button>
      }
    >
      {loading ? (
        <div style={{ textAlign: 'center', padding: 60 }}>
          <Spin size="large" />
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* 双模式选择卡片 */}
          <div>
            <div className="terminal-section-title" style={{ marginBottom: 8 }}>
              第一步：选择模型交易模式（所有参赛大模型共用同一模式与策略）
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <button
                type="button"
                onClick={() => setSelectionMode('fixed')}
                style={{
                  textAlign: 'left',
                  padding: '12px 14px',
                  borderRadius: 8,
                  border: selectionMode === 'fixed' ? '2px solid #0f172a' : '1px solid #e2e8f0',
                  background: selectionMode === 'fixed' ? '#f8fafc' : '#ffffff',
                  cursor: 'pointer'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                  <strong style={{ fontSize: 13.5, color: '#0f172a' }}>
                    <AimOutlined /> 模式一：指定标的一致交易
                  </strong>
                  {selectionMode === 'fixed' && <Tag color="processing" style={{ margin: 0 }}>当前</Tag>}
                </div>
                <div style={{ fontSize: 12, color: '#64748b', lineHeight: 1.5 }}>
                  由你指定具体的股票或场内 ETF，所有模型交易<strong>完全相同的标的</strong>，纯粹对比择时与仓位收益差异。
                </div>
              </button>

              <button
                type="button"
                onClick={() => setSelectionMode('universe')}
                style={{
                  textAlign: 'left',
                  padding: '12px 14px',
                  borderRadius: 8,
                  border: selectionMode === 'universe' ? '2px solid #0f172a' : '1px solid #e2e8f0',
                  background: selectionMode === 'universe' ? '#f8fafc' : '#ffffff',
                  cursor: 'pointer'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                  <strong style={{ fontSize: 13.5, color: '#0f172a' }}>
                    <CompassOutlined /> 模式二：给定范围自主选股
                  </strong>
                  {selectionMode === 'universe' && <Tag color="processing" style={{ margin: 0 }}>当前</Tag>}
                </div>
                <div style={{ fontSize: 12, color: '#64748b', lineHeight: 1.5 }}>
                  设定一个股票/ETF 候选范围，每轮实时拉取全范围行情，由<strong>模型自己挑买哪几只、卖哪几只</strong>。
                </div>
              </button>
            </div>
          </div>

          {/* 标的 / 范围配置区 */}
          <div
            style={{
              padding: 14,
              background: '#f8fafc',
              borderRadius: 8,
              border: '1px solid #e2e8f0',
              display: 'flex',
              flexDirection: 'column',
              gap: 10
            }}
          >
            {selectionMode === 'fixed' ? (
              <>
                <div style={{ fontWeight: 700, fontSize: 13 }}>
                  指定所有模型共同交易的股票 / 场内 ETF 基金（已选 {fixedSymbols.length} 只）
                </div>
                <Select
                  mode="multiple"
                  style={{ width: '100%' }}
                  placeholder="选择股票或 ETF 基金"
                  value={fixedSymbols}
                  onChange={setFixedSymbols}
                  options={catalogOptions}
                  optionFilterProp="label"
                />
              </>
            ) : (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <span style={{ fontWeight: 700, fontSize: 13 }}>
                    设定模型自主选股的候选范围（当前 {stockPool.length} 只：{scopeLabel}）
                  </span>
                  <Space wrap size={4}>
                    {scopePresets.map((sp) => (
                      <Button
                        key={sp.key}
                        size="small"
                        type={scopeLabel === sp.label ? 'primary' : 'default'}
                        onClick={() => applyScopePreset(sp.key)}
                      >
                        {sp.label.split('（')[0]}
                      </Button>
                    ))}
                  </Space>
                </div>
                <Select
                  mode="multiple"
                  style={{ width: '100%' }}
                  placeholder="自定义候选股票与 ETF 池"
                  value={stockPool}
                  onChange={(vals) => {
                    setStockPool(vals);
                    setScopeLabel('自定义候选范围');
                  }}
                  options={catalogOptions}
                  optionFilterProp="label"
                  maxTagCount={8}
                />
              </>
            )}

            {/* 支持输入任意 6 位股票/ETF代码实时查询并添加 */}
            <div style={{ display: 'flex', gap: 8, marginTop: 2 }}>
              <Input
                value={customCodeInput}
                onChange={(e) => setCustomCodeInput(e.target.value)}
                onPressEnter={handleLookupAndAdd}
                placeholder="输入任意 6 位 A 股或场内 ETF 代码（如 510500、513100、000333）实时查询添加"
              />
              <Button icon={<PlusOutlined />} loading={addingCode} onClick={handleLookupAndAdd}>
                查价并添加
              </Button>
            </div>
          </div>

          <Divider style={{ margin: '2px 0' }} />

          {/* 统一策略参数与共享 System Prompt */}
          <div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 10
              }}
            >
              <span className="terminal-section-title">第二步：配置全员共享的统一策略与风控纪律</span>
              <Select
                size="small"
                placeholder="一键套用策略模板"
                style={{ width: 210 }}
                onChange={applyStrategyPreset}
                options={presets.map((p) => ({ value: p.key, label: p.name }))}
              />
            </div>

            <Form form={form} layout="vertical" size="middle">
              <Form.Item name="name" label="统一策略名称" rules={[{ required: true }]}>
                <Input />
              </Form.Item>

              <Form.Item
                name="systemPrompt"
                label="共享系统提示词（System Prompt — 所有参赛模型收到完全相同的指令）"
                rules={[{ required: true, message: '请填写统一策略提示词' }]}
              >
                <Input.TextArea rows={5} />
              </Form.Item>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
                <Form.Item name="initialCapital" label="初始资金（元）">
                  <InputNumber min={100000} step={100000} style={{ width: '100%' }} />
                </Form.Item>
                <Form.Item name="maxSingleWeightPct" label="单标的仓位上限 (%)">
                  <InputNumber min={10} max={60} style={{ width: '100%' }} />
                </Form.Item>
                <Form.Item name="maxPositions" label="最大同时持股数">
                  <InputNumber min={1} max={15} style={{ width: '100%' }} />
                </Form.Item>
                <Form.Item name="stopLossPct" label="参考止损线 (%)">
                  <InputNumber min={-30} max={-1} style={{ width: '100%' }} />
                </Form.Item>
                <Form.Item name="takeProfitPct" label="参考止盈线 (%)">
                  <InputNumber min={3} max={100} style={{ width: '100%' }} />
                </Form.Item>
                <Form.Item name="stocksPerRound" label="模式二每轮自选上限">
                  <InputNumber min={1} max={10} style={{ width: '100%' }} />
                </Form.Item>
              </div>

              <Divider style={{ margin: '10px 0 14px' }} />

              {/* 第三步：盘中自动监听与定时/异动触发频率设置 */}
              <div className="terminal-section-title" style={{ marginBottom: 10 }}>
                第三步：盘中自动监听 &amp; 决策触发频率（默认开启）
              </div>

              <div
                style={{
                  padding: 14,
                  background: '#f8fafc',
                  borderRadius: 8,
                  border: '1px solid #e2e8f0',
                  marginBottom: 12
                }}
              >
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <Form.Item
                    name="monitorEnabled"
                    label="盘中自动行情监听"
                    valuePropName="checked"
                    style={{ marginBottom: 10 }}
                  >
                    <Switch checkedChildren="默认开启" unCheckedChildren="已暂停" />
                  </Form.Item>

                  <Form.Item
                    name="tradingHoursOnly"
                    label="仅限 A 股开盘时段 (09:30-15:00)"
                    valuePropName="checked"
                    extra="盘后/周末想实测自动轮询可临时关闭"
                    style={{ marginBottom: 10 }}
                  >
                    <Switch checkedChildren="仅交易时段" unCheckedChildren="全天候运行" />
                  </Form.Item>
                </div>

                <Form.Item label="AI 决策触发方式" style={{ marginBottom: 12 }}>
                  <Radio.Group
                    value={triggerMode}
                    onChange={(e) => setTriggerMode(e.target.value)}
                    optionType="button"
                    buttonStyle="solid"
                    size="small"
                  >
                    <Radio.Button value="hybrid">定时 + 异动双触发</Radio.Button>
                    <Radio.Button value="interval">仅定时触发</Radio.Button>
                    <Radio.Button value="alert">仅异动触发 (省Token)</Radio.Button>
                    <Radio.Button value="manual">仅监听行情 (手动)</Radio.Button>
                  </Radio.Group>
                </Form.Item>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
                  <Form.Item name="monitorIntervalSec" label="行情监听间隔">
                    <Select
                      options={[
                        { value: 10, label: '每 10 秒' },
                        { value: 15, label: '每 15 秒' },
                        { value: 30, label: '每 30 秒 (默认)' },
                        { value: 60, label: '每 60 秒' }
                      ]}
                    />
                  </Form.Item>

                  {(triggerMode === 'hybrid' || triggerMode === 'interval') && (
                    <Form.Item name="decisionIntervalMin" label="定时 AI 决策频率">
                      <Select
                        options={[
                          { value: 5, label: '每 5 分钟' },
                          { value: 15, label: '每 15 分钟' },
                          { value: 30, label: '每 30 分钟 (默认)' },
                          { value: 60, label: '每 60 分钟' },
                          { value: 120, label: '每 2 小时' }
                        ]}
                      />
                    </Form.Item>
                  )}

                  {(triggerMode === 'hybrid' || triggerMode === 'alert') && (
                    <Form.Item name="alertPriceChangePct" label="价格异动阈值 (±%)">
                      <InputNumber min={0.5} max={10} step={0.5} style={{ width: '100%' }} />
                    </Form.Item>
                  )}
                </div>

                {(triggerMode === 'hybrid' || triggerMode === 'alert') && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
                    <Form.Item name="alertCooldownMin" label="异动防抖冷却 (分钟)" style={{ marginBottom: 0 }}>
                      <InputNumber min={1} max={120} style={{ width: '100%' }} />
                    </Form.Item>
                    <Form.Item
                      name="alertTriggerOnStopTake"
                      label="触及止盈/止损即触发"
                      valuePropName="checked"
                      style={{ marginBottom: 0 }}
                    >
                      <Switch checkedChildren="开启" unCheckedChildren="关闭" />
                    </Form.Item>
                    <Form.Item
                      name="autoUseStrictLLM"
                      label="自动回合仅跑真实LLM"
                      valuePropName="checked"
                      style={{ marginBottom: 0 }}
                    >
                      <Switch checkedChildren="严格LLM" unCheckedChildren="允许演示" />
                    </Form.Item>
                  </div>
                )}
              </div>
            </Form>
          </div>

          {/* 重置与重新开赛动作 */}
          <div
            style={{
              padding: 12,
              borderRadius: 8,
              background: '#fffbeb',
              border: '1px solid #fde68a',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap'
            }}
          >
            <div style={{ fontSize: 12, color: '#92400e', maxWidth: 340 }}>
              <strong>切换策略/模式后重新对比？</strong>
              可清空历史账本从 Day 0（全员 ¥100万现金）开启纯实盘对比，或基于真实历史 K 线立即重跑 90 日演示。
            </div>
            <Space>
              <Popconfirm
                title="保存配置并基于真实历史 K 线重跑 90 日建账？"
                onConfirm={() => handleSaveAndReset('demo_replay')}
              >
                <Button size="small" icon={<ReloadOutlined />} loading={resetting}>
                  按新策略重跑90日
                </Button>
              </Popconfirm>
              <Popconfirm
                title="清空全部模拟历史账本至 Day 0（全员 ¥100万现金），准备纯实时大模型开赛？"
                onConfirm={() => handleSaveAndReset('clean')}
              >
                <Button size="small" danger icon={<ThunderboltOutlined />} loading={resetting}>
                  清零至Day0重新开赛
                </Button>
              </Popconfirm>
            </Space>
          </div>
        </div>
      )}
    </Drawer>
  );
}
