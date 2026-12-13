import { useCallback, useEffect, useState } from 'react';
import {
  AutoComplete,
  Button,
  Modal,
  Form,
  Input,
  Select,
  Switch,
  Tag,
  Space,
  Popconfirm,
  Spin,
  message
} from 'antd';
import {
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  LineChartOutlined,
  ApiOutlined,
  SettingOutlined,
  CheckCircleFilled,
  CloseCircleFilled
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import {
  createModel,
  deleteModel,
  getAIProviders,
  getModels,
  toggleModel,
  updateModel
} from '../services/modelService';
import { getUnifiedStrategy } from '../services/arenaService';
import StrategyConfigDrawer from '../components/StrategyConfigDrawer';
import type { AIProviderInfo, ModelEntity, UnifiedStrategy } from '../types/arena';
import { formatCNY, getProviderLabel } from '../utils/format';

const COLOR_SWATCHES = ['#2563eb', '#059669', '#7c3aed', '#0891b2', '#ea580c', '#db2777', '#ca8a04', '#dc2626'];

export default function ModelsPage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [models, setModels] = useState<ModelEntity[]>([]);
  const [providers, setProviders] = useState<AIProviderInfo[]>([]);
  const [strategy, setStrategy] = useState<UnifiedStrategy | null>(null);
  const [strategyOpen, setStrategyOpen] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingModel, setEditingModel] = useState<ModelEntity | null>(null);
  const [saving, setSaving] = useState(false);
  const [selectedProvider, setSelectedProvider] = useState<string>('siliconflow');
  const [form] = Form.useForm();

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const [modelRes, providerRes, stratRes] = await Promise.all([
        getModels({ pageSize: 100 }),
        getAIProviders(),
        getUnifiedStrategy()
      ]);
      setModels(modelRes.list || []);
      setProviders(providerRes || []);
      setStrategy(stratRes.strategy);
    } catch (err: any) {
      message.error(err?.message || '加载模型列表失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openCreateModal = () => {
    setEditingModel(null);
    setSelectedProvider('siliconflow');
    form.setFieldsValue({
      name: '',
      provider: 'siliconflow',
      modelName: 'deepseek-ai/DeepSeek-V4-Pro',
      color: COLOR_SWATCHES[models.length % COLOR_SWATCHES.length],
      description: ''
    });
    setModalOpen(true);
  };

  const openEditModal = (m: ModelEntity) => {
    setEditingModel(m);
    const prov = m.provider || 'quant';
    setSelectedProvider(prov);
    form.setFieldsValue({
      name: m.name,
      provider: prov,
      modelName: m.modelName || m.algorithm,
      color: m.color || '#2563eb',
      description: m.description || ''
    });
    setModalOpen(true);
  };

  const handleProviderChange = (prov: string) => {
    setSelectedProvider(prov);
    const found = providers.find((p) => p.name === prov);
    if (found && found.models.length > 0) {
      form.setFieldValue('modelName', found.models[0]);
    }
  };

  const handleSubmit = async (values: any) => {
    try {
      setSaving(true);
      const payload = {
        ...values,
        riskProfile: strategy?.riskProfile || 'moderate',
        initialCapital: strategy?.initialCapital || 1000000
      };
      if (editingModel) {
        await updateModel(editingModel.id, payload);
        message.success('参赛模型已更新');
      } else {
        await createModel(payload);
        message.success('新参赛模型已加入同策略竞技场');
      }
      setModalOpen(false);
      await loadData();
    } catch (err: any) {
      message.error(err?.message || '保存模型失败');
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (id: number) => {
    try {
      await toggleModel(id);
      await loadData();
    } catch (err: any) {
      message.error(err?.message || '切换状态失败');
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await deleteModel(id);
      message.success('模型已删除');
      await loadData();
    } catch (err: any) {
      message.error(err?.message || '删除模型失败');
    }
  };

  const currentProviderModels =
    providers.find((p) => p.name === selectedProvider)?.models || [];
  const providerReadyMap = new Map(providers.map((p) => [p.name, p.ready]));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* 全局统一基准策略摘要卡 */}
      {strategy && (
        <div className="terminal-panel" style={{ padding: '16px 20px', borderLeft: '4px solid #0f172a' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <Space style={{ marginBottom: 6 }}>
                <Tag color="processing" style={{ margin: 0, fontWeight: 700 }}>
                  全员共享统一策略（控制变量）
                </Tag>
                <Tag color={strategy.selectionMode === 'fixed' ? 'blue' : 'purple'} style={{ margin: 0 }}>
                  {strategy.selectionMode === 'fixed'
                    ? `模式一：指定标的 (${strategy.fixedSymbols.length} 只)`
                    : `模式二：范围自选 (${strategy.universeScopeLabel} · ${strategy.stockPool.length} 只)`}
                </Tag>
              </Space>
              <div style={{ fontSize: 17, fontWeight: 800, color: '#0f172a' }}>{strategy.name}</div>
              <div className="mono-num" style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>
                初始资金 {formatCNY(strategy.initialCapital, 0)} · 单标的上限{' '}
                {Math.round(strategy.maxSingleWeight * 100)}% · 最大持股 {strategy.maxPositions} 只 · 止损{' '}
                {strategy.stopLossPct}% / 止盈 +{strategy.takeProfitPct}% ·{' '}
                <strong>
                  {strategy.monitorEnabled
                    ? `自动监听(每${strategy.monitorIntervalSec}s · ${
                        strategy.triggerMode === 'hybrid'
                          ? `定时${strategy.decisionIntervalMin}分+异动±${strategy.alertPriceChangePct}%`
                          : strategy.triggerMode === 'interval'
                            ? `定时${strategy.decisionIntervalMin}分`
                            : strategy.triggerMode === 'alert'
                              ? `异动±${strategy.alertPriceChangePct}%`
                              : '仅监听行情'
                      })`
                    : '自动监听已暂停'}
                </strong>
              </div>
            </div>
            <Button type="primary" icon={<SettingOutlined />} onClick={() => setStrategyOpen(true)}>
              编辑统一策略 / 切换双模式
            </Button>
          </div>
          <div
            style={{
              marginTop: 10,
              padding: '10px 12px',
              background: '#f8fafc',
              borderRadius: 6,
              border: '1px solid #e2e8f0',
              fontSize: 12,
              color: '#475569',
              whiteSpace: 'pre-line',
              lineHeight: 1.6
            }}
          >
            {strategy.systemPrompt}
          </div>
        </div>
      )}

      {/* LLM 提供商接入状态 */}
      <div className="terminal-panel">
        <div className="terminal-panel-header">
          <Space>
            <ApiOutlined />
            <span style={{ fontWeight: 800 }}>LLM 提供商接入状态</span>
            <span style={{ fontSize: 12, color: '#64748b' }}>
              （在 backend/.env 开启对应提供商开关后，下方模型即实时调用真实大模型 API）
            </span>
          </Space>
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreateModal}>
            添加参赛大模型
          </Button>
        </div>
        <div
          style={{
            padding: 14,
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(215px, 1fr))',
            gap: 10
          }}
        >
          {providers.map((p) => (
            <div
              key={p.name}
              style={{
                border: '1px solid #e2e8f0',
                borderRadius: 6,
                padding: '10px 12px',
                background: p.ready ? '#f8fafc' : '#ffffff'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: 13 }}>{p.displayName}</strong>
                {p.ready ? (
                  <Tag icon={<CheckCircleFilled />} color="success" style={{ margin: 0 }}>
                    真实API就绪
                  </Tag>
                ) : p.configured && p.requiresKey ? (
                  <Tag color="warning" style={{ margin: 0 }}>
                    已填Key·未启用
                  </Tag>
                ) : (
                  <Tag icon={<CloseCircleFilled />} color="default" style={{ margin: 0 }}>
                    未配置Key
                  </Tag>
                )}
              </div>
              <div
                className="mono-num"
                style={{
                  fontSize: 11,
                  color: '#64748b',
                  marginTop: 6,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis'
                }}
              >
                {p.models.slice(0, 2).join(', ')}
                {p.models.length > 2 ? ` +${p.models.length - 2}` : ''}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 参赛模型卡片列表 */}
      {loading ? (
        <div style={{ textAlign: 'center', padding: 60 }}>
          <Spin size="large" />
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))',
            gap: 14
          }}
        >
          {models.map((m) => {
            const isLLMReady = providerReadyMap.get(m.provider || '') === true;
            return (
              <div
                key={m.id}
                className="terminal-panel"
                style={{
                  padding: 16,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                  borderTop: `3px solid ${m.color || '#2563eb'}`,
                  opacity: m.isActive ? 1 : 0.6
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <div>
                    <div style={{ fontSize: 16, fontWeight: 800, color: '#0f172a' }}>{m.name}</div>
                    <div className="mono-num" style={{ fontSize: 11.5, color: '#64748b', marginTop: 2 }}>
                      {getProviderLabel(m.provider)} · {m.modelName || m.algorithm}
                    </div>
                  </div>
                  <Switch
                    checked={m.isActive}
                    checkedChildren="参战"
                    unCheckedChildren="暂停"
                    onChange={() => handleToggle(m.id)}
                  />
                </div>

                <Space wrap size={6}>
                  <Tag color={isLLMReady ? 'green' : 'default'} style={{ margin: 0 }}>
                    {isLLMReady ? '真实 LLM 决策' : '本地演示态（待开 Key）'}
                  </Tag>
                  <Tag style={{ margin: 0 }}>遵循全局统一策略</Tag>
                </Space>

                {m.description && (
                  <p style={{ fontSize: 12.5, color: '#475569', margin: 0, lineHeight: 1.55 }}>
                    {m.description}
                  </p>
                )}

                <div
                  style={{
                    marginTop: 'auto',
                    paddingTop: 10,
                    borderTop: '1px solid #f1f5f9',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center'
                  }}
                >
                  <Button
                    type="link"
                    size="small"
                    icon={<LineChartOutlined />}
                    style={{ padding: 0, fontWeight: 600 }}
                    onClick={() => navigate(`/model/${m.id}`)}
                  >
                    查看净值与持仓
                  </Button>
                  <Space size={4}>
                    <Button size="small" icon={<EditOutlined />} onClick={() => openEditModal(m)}>
                      编辑
                    </Button>
                    <Popconfirm
                      title="确定移除该参赛模型及其模拟账本？"
                      okText="删除"
                      cancelText="取消"
                      onConfirm={() => handleDelete(m.id)}
                    >
                      <Button size="small" danger icon={<DeleteOutlined />} />
                    </Popconfirm>
                  </Space>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 添加/编辑参赛大模型弹窗 */}
      <Modal
        open={modalOpen}
        title={editingModel ? `编辑参赛模型 · ${editingModel.name}` : '添加参赛大模型（自动继承全局统一策略）'}
        onCancel={() => setModalOpen(false)}
        onOk={() => form.submit()}
        confirmLoading={saving}
        width={520}
      >
        <Form form={form} layout="vertical" onFinish={handleSubmit}>
          <Form.Item
            name="name"
            label="模型显示名称"
            rules={[{ required: true, message: '请输入模型名称' }]}
          >
            <Input placeholder="例如：GPT-6.3 Astra / Claude Opus 5.5 / Gemini 4 Carbon / Qwen4-Max" />
          </Form.Item>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 4 }}>
            <Form.Item name="provider" label="LLM 提供商" rules={[{ required: true }]}>
              <Select
                onChange={handleProviderChange}
                options={providers.map((p) => ({
                  value: p.name,
                  label: `${p.displayName}${p.ready ? ' (已就绪)' : ''}`
                }))}
              />
            </Form.Item>

            <Form.Item
              name="modelName"
              label="模型标识 (Model ID，可下拉选或直接手动输入)"
              extra="支持下拉点选最新官方模型，或直接手敲任意模型 ID（如 gpt-6.3-astra、claude-opus-5-5、qwen4-max、gemini-4-carbon 或本地 Ollama 模型名）"
              rules={[{ required: true, message: '请选择或手动输入模型 ID' }]}
            >
              <AutoComplete
                allowClear
                placeholder="下拉选择，或直接输入任意模型 ID..."
                options={currentProviderModels.map((mn) => ({ value: mn, label: mn }))}
                filterOption={(inputValue, option) =>
                  String(option?.value || '')
                    .toLowerCase()
                    .includes(inputValue.trim().toLowerCase())
                }
              />
            </Form.Item>
          </div>

          <Form.Item name="color" label="曲线主题色">
            <Select
              options={COLOR_SWATCHES.map((c) => ({
                value: c,
                label: (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ width: 12, height: 12, borderRadius: '50%', background: c }} />
                    <span className="mono-num">{c}</span>
                  </span>
                )
              }))}
            />
          </Form.Item>

          <Form.Item name="description" label="备注说明（可选）">
            <Input placeholder="例如：用于对比推理模型与通用模型在同策略下的胜率差异" />
          </Form.Item>
        </Form>
      </Modal>

      <StrategyConfigDrawer
        open={strategyOpen}
        onClose={() => setStrategyOpen(false)}
        onUpdated={loadData}
      />
    </div>
  );
}
