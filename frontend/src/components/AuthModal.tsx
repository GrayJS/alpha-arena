import { useState } from 'react';
import { Modal, Tabs, Form, Input, Button, message, Typography, Space } from 'antd';
import { LockOutlined, MailOutlined, UserOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { useAuthStore } from '../stores/authStore';

const { Text } = Typography;

export default function AuthModal() {
  const { authModalOpen, closeAuthModal, login, register } = useAuthStore();
  const [activeTab, setActiveTab] = useState<'login' | 'register'>('login');
  const [submitting, setSubmitting] = useState(false);
  const [loginForm] = Form.useForm();
  const [registerForm] = Form.useForm();

  const handleLogin = async (values: { account: string; password: string }) => {
    try {
      setSubmitting(true);
      await login(values.account, values.password);
      message.success('欢迎回到 Alpha Arena');
      loginForm.resetFields();
    } catch (err: any) {
      message.error(err?.message || '登录失败，请检查账号或密码');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (values: { username: string; email: string; password: string }) => {
    try {
      setSubmitting(true);
      await register(values.username, values.email, values.password);
      message.success('注册并登录成功');
      registerForm.resetFields();
    } catch (err: any) {
      message.error(err?.message || '注册失败');
    } finally {
      setSubmitting(false);
    }
  };

  const fillDemoAccount = () => {
    setActiveTab('login');
    loginForm.setFieldsValue({
      account: 'demo@alpha-arena.cn',
      password: 'demo123456'
    });
  };

  return (
    <Modal
      open={authModalOpen}
      onCancel={closeAuthModal}
      footer={null}
      width={420}
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontWeight: 800, letterSpacing: '-0.02em' }}>Alpha Arena</span>
          <span style={{ fontSize: 12, color: '#64748b', fontWeight: 500 }}>量化账户</span>
        </div>
      }
    >
      <Tabs
        activeKey={activeTab}
        onChange={(k) => setActiveTab(k as 'login' | 'register')}
        items={[
          {
            key: 'login',
            label: '登录',
            children: (
              <Form form={loginForm} layout="vertical" onFinish={handleLogin} size="large">
                <Form.Item
                  name="account"
                  label="邮箱或用户名"
                  rules={[{ required: true, message: '请输入邮箱或用户名' }]}
                >
                  <Input prefix={<UserOutlined />} placeholder="demo@alpha-arena.cn" />
                </Form.Item>
                <Form.Item
                  name="password"
                  label="密码"
                  rules={[{ required: true, message: '请输入密码' }]}
                >
                  <Input.Password prefix={<LockOutlined />} placeholder="输入密码" />
                </Form.Item>
                <Button type="primary" htmlType="submit" block loading={submitting}>
                  立即登录
                </Button>
                <div
                  style={{
                    marginTop: 14,
                    padding: '10px 12px',
                    background: '#f8fafc',
                    borderRadius: 6,
                    border: '1px solid #e2e8f0',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center'
                  }}
                >
                  <Space direction="vertical" size={0}>
                    <Text style={{ fontSize: 12, color: '#475569' }}>内置体验账号</Text>
                    <Text className="mono-num" style={{ fontSize: 11, color: '#64748b' }}>
                      demo@alpha-arena.cn / demo123456
                    </Text>
                  </Space>
                  <Button size="small" icon={<ThunderboltOutlined />} onClick={fillDemoAccount}>
                    一键填入
                  </Button>
                </div>
              </Form>
            )
          },
          {
            key: 'register',
            label: '注册新账号',
            children: (
              <Form form={registerForm} layout="vertical" onFinish={handleRegister} size="large">
                <Form.Item
                  name="username"
                  label="用户名"
                  rules={[{ required: true, message: '请输入用户名' }]}
                >
                  <Input prefix={<UserOutlined />} placeholder="例如：QuantMaster" />
                </Form.Item>
                <Form.Item
                  name="email"
                  label="邮箱"
                  rules={[
                    { required: true, message: '请输入邮箱' },
                    { type: 'email', message: '请输入有效的邮箱格式' }
                  ]}
                >
                  <Input prefix={<MailOutlined />} placeholder="you@example.com" />
                </Form.Item>
                <Form.Item
                  name="password"
                  label="密码（至少 6 位）"
                  rules={[
                    { required: true, message: '请输入密码' },
                    { min: 6, message: '密码至少 6 位' }
                  ]}
                >
                  <Input.Password prefix={<LockOutlined />} placeholder="设置登录密码" />
                </Form.Item>
                <Button type="primary" htmlType="submit" block loading={submitting}>
                  创建账号并进入竞技场
                </Button>
              </Form>
            )
          }
        ]}
      />
    </Modal>
  );
}
