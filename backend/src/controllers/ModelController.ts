import { Response } from 'express';
import { AIModel, Account, Trade, Position, DecisionLog } from '../models';
import { AuthRequest } from '../middleware/auth';
import logger from '../utils/logger';

const COLOR_PALETTE = ['#2563eb', '#7c3aed', '#0891b2', '#ea580c', '#059669', '#db2777', '#ca8a04', '#4f46e5'];

/**
 * 模型管理控制器（支持查询、创建自定义 AI 模型、更新策略 Prompt、启停与删除）
 */
class ModelController {
  async getModels(req: AuthRequest, res: Response) {
    try {
      const { isActive, riskProfile, page = 1, pageSize = 50 } = req.query;
      const where: any = {};

      if (isActive !== undefined && isActive !== '') {
        where.isActive = isActive === 'true';
      }
      if (riskProfile && riskProfile !== 'all') {
        where.riskProfile = riskProfile;
      }

      const limit = Math.min(100, Math.max(1, Number(pageSize) || 50));
      const offset = (Math.max(1, Number(page) || 1) - 1) * limit;

      const { count, rows } = await AIModel.findAndCountAll({
        where,
        limit,
        offset,
        order: [['id', 'ASC']]
      });

      const list = rows.map((m) => ({
        ...m.toJSON(),
        initialCapital: Number(m.initialCapital) || 1000000
      }));

      res.json({
        code: 0,
        data: {
          list,
          total: count,
          page: Number(page),
          pageSize: limit,
          totalPages: Math.ceil(count / limit)
        },
        message: 'success'
      });
    } catch (error) {
      logger.error('获取模型列表失败:', error);
      res.status(500).json({ code: -1, message: '获取模型列表失败' });
    }
  }

  async getModelById(req: AuthRequest, res: Response) {
    try {
      const { id } = req.params;
      const model = await AIModel.findByPk(id);
      if (!model) {
        return res.status(404).json({ code: -1, message: '模型不存在' });
      }

      res.json({
        code: 0,
        data: {
          ...model.toJSON(),
          initialCapital: Number(model.initialCapital) || 1000000
        },
        message: 'success'
      });
    } catch (error) {
      logger.error('获取模型详情失败:', error);
      res.status(500).json({ code: -1, message: '获取模型详情失败' });
    }
  }

  async createModel(req: AuthRequest, res: Response) {
    try {
      const {
        name,
        algorithm,
        provider = 'quant',
        modelName = 'balanced-factor',
        systemPrompt,
        initialCapital = 1000000,
        color,
        description,
        riskProfile = 'moderate'
      } = req.body || {};

      if (!name || !String(name).trim()) {
        return res.status(400).json({ code: -1, message: '模型名称不能为空' });
      }

      const resolvedAlgo = algorithm || `${provider}:${modelName}`;
      const existingCount = await AIModel.count();
      const resolvedColor = color || COLOR_PALETTE[existingCount % COLOR_PALETTE.length];
      const capital = Math.max(100000, Number(initialCapital) || 1000000);

      const model = await AIModel.create({
        name: String(name).trim(),
        algorithm: resolvedAlgo,
        provider,
        modelName,
        systemPrompt: systemPrompt ? String(systemPrompt).trim() : undefined,
        initialCapital: capital,
        color: resolvedColor,
        description: description ? String(description).trim() : undefined,
        riskProfile,
        userId: req.user?.userId,
        isActive: true
      });

      // 为新创建的模型初始化当天净值 1.0 账户，使其立即可参与实盘竞技回合
      const today = new Date().toISOString().split('T')[0];
      await Account.create({
        modelId: model.id,
        nav: 1.0,
        navChange: 0,
        navChangePercent: 0,
        totalAssets: capital,
        cash: capital,
        positions: 0,
        date: today
      });

      res.status(201).json({
        code: 0,
        data: {
          ...model.toJSON(),
          initialCapital: capital
        },
        message: '自定义模型创建成功'
      });
    } catch (error) {
      logger.error('创建模型失败:', error);
      res.status(500).json({ code: -1, message: '创建模型失败' });
    }
  }

  async updateModel(req: AuthRequest, res: Response) {
    try {
      const { id } = req.params;
      const model = await AIModel.findByPk(id);
      if (!model) {
        return res.status(404).json({ code: -1, message: '模型不存在' });
      }

      const { name, provider, modelName, systemPrompt, description, riskProfile, color, isActive } =
        req.body || {};

      const nextProvider = provider ?? model.provider;
      const nextModelName = modelName ?? model.modelName;

      await model.update({
        ...(name !== undefined ? { name: String(name).trim() } : {}),
        ...(provider !== undefined ? { provider } : {}),
        ...(modelName !== undefined ? { modelName } : {}),
        ...(provider !== undefined || modelName !== undefined
          ? { algorithm: `${nextProvider}:${nextModelName}` }
          : {}),
        ...(systemPrompt !== undefined ? { systemPrompt } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(riskProfile !== undefined ? { riskProfile } : {}),
        ...(color !== undefined ? { color } : {}),
        ...(isActive !== undefined ? { isActive: Boolean(isActive) } : {})
      });

      res.json({
        code: 0,
        data: {
          ...model.toJSON(),
          initialCapital: Number(model.initialCapital) || 1000000
        },
        message: '模型配置已更新'
      });
    } catch (error) {
      logger.error('更新模型失败:', error);
      res.status(500).json({ code: -1, message: '更新模型失败' });
    }
  }

  async toggleModel(req: AuthRequest, res: Response) {
    try {
      const { id } = req.params;
      const model = await AIModel.findByPk(id);
      if (!model) {
        return res.status(404).json({ code: -1, message: '模型不存在' });
      }

      await model.update({ isActive: !model.isActive });
      res.json({
        code: 0,
        data: model,
        message: model.isActive ? '模型已启用' : '模型已暂停'
      });
    } catch (error) {
      logger.error('切换模型状态失败:', error);
      res.status(500).json({ code: -1, message: '切换模型状态失败' });
    }
  }

  async deleteModel(req: AuthRequest, res: Response) {
    try {
      const { id } = req.params;
      const model = await AIModel.findByPk(id);
      if (!model) {
        return res.status(404).json({ code: -1, message: '模型不存在' });
      }

      await Trade.destroy({ where: { modelId: model.id } });
      await Position.destroy({ where: { modelId: model.id } });
      await DecisionLog.destroy({ where: { modelId: model.id } });
      await Account.destroy({ where: { modelId: model.id } });
      await model.destroy();

      res.json({ code: 0, data: { id: Number(id) }, message: '模型及其模拟账本已删除' });
    } catch (error) {
      logger.error('删除模型失败:', error);
      res.status(500).json({ code: -1, message: '删除模型失败' });
    }
  }
}

export default new ModelController();
