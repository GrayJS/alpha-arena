import { ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, Dropdown, Avatar } from 'antd';
import {
  FundOutlined,
  TrophyOutlined,
  RobotOutlined,
  PlayCircleOutlined,
  LogoutOutlined,
  LoginOutlined
} from '@ant-design/icons';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import AuthModal from './AuthModal';
import './Layout.css';

interface LayoutProps {
  children: ReactNode;
}

const NAV_ITEMS = [
  { key: '/', label: '实盘竞技 LIVE', icon: <FundOutlined /> },
  { key: '/leaderboard', label: '排行榜', icon: <TrophyOutlined /> },
  { key: '/models', label: '模型广场', icon: <RobotOutlined /> },
  { key: '/replay', label: '历史回放', icon: <PlayCircleOutlined /> }
];

function Layout({ children }: LayoutProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, hydrate, openAuthModal, logout } = useAuthStore();

  const navGroupRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [indicator, setIndicator] = useState({ left: 0, width: 0, visible: false });

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  // 仅当位于主导航分组内时平滑滑动指示器；跳转到详情页等跨组路由时淡出指示器
  useLayoutEffect(() => {
    const activeItem = NAV_ITEMS.find((item) => item.key === location.pathname);
    if (!activeItem || !navGroupRef.current) {
      setIndicator((prev) => ({ ...prev, visible: false }));
      return;
    }
    const btn = itemRefs.current[activeItem.key];
    if (btn) {
      setIndicator({
        left: btn.offsetLeft,
        width: btn.offsetWidth,
        visible: true
      });
    }
  }, [location.pathname]);

  return (
    <div className="arena-shell">
      <header className="arena-header">
        <div className="arena-brand" onClick={() => navigate('/')}>
          <span className="arena-brand-title">Alpha Arena</span>
          <span className="arena-brand-tag">A股实盘仿真</span>
        </div>

        <nav className="arena-nav-group" ref={navGroupRef} aria-label="主导航">
          {NAV_ITEMS.map((item) => {
            const isActive = location.pathname === item.key;
            return (
              <button
                key={item.key}
                type="button"
                ref={(el) => {
                  itemRefs.current[item.key] = el;
                }}
                className={`arena-nav-item ${isActive ? 'active' : ''}`}
                onClick={() => navigate(item.key)}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
          <span
            className="arena-nav-indicator"
            style={{
              transform: `translateX(${indicator.left}px)`,
              width: indicator.width,
              opacity: indicator.visible ? 1 : 0
            }}
          />
        </nav>

        <div className="arena-header-right">
          <span className="live-dot-badge" title="A股模拟撮合引擎在线">
            <span className="live-dot" />
            CN-A T+1 ENGINE
          </span>

          {user ? (
            <Dropdown
              menu={{
                items: [
                  {
                    key: 'profile',
                    label: (
                      <div style={{ padding: '2px 0' }}>
                        <div style={{ fontWeight: 600 }}>{user.username}</div>
                        <div style={{ fontSize: 11, color: '#64748b' }}>{user.email}</div>
                      </div>
                    ),
                    disabled: true
                  },
                  { type: 'divider' },
                  {
                    key: 'models',
                    icon: <RobotOutlined />,
                    label: '管理我的模型',
                    onClick: () => navigate('/models')
                  },
                  {
                    key: 'logout',
                    icon: <LogoutOutlined />,
                    label: '退出登录',
                    danger: true,
                    onClick: logout
                  }
                ]
              }}
              placement="bottomRight"
            >
              <Button
                type="text"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  height: 36,
                  padding: '0 10px'
                }}
              >
                <Avatar size={24} style={{ backgroundColor: '#0f172a', fontSize: 12 }}>
                  {user.username.slice(0, 1).toUpperCase()}
                </Avatar>
                <span style={{ fontWeight: 600, fontSize: 13 }}>{user.username}</span>
              </Button>
            </Dropdown>
          ) : (
            <Button
              size="middle"
              icon={<LoginOutlined />}
              onClick={openAuthModal}
              style={{ height: 34, fontWeight: 600 }}
            >
              登录 / 注册
            </Button>
          )}
        </div>
      </header>

      <main className="arena-main page-fade-enter" key={location.pathname}>
        {children}
      </main>

      <footer className="arena-footer">
        <span>Alpha Arena · A股版 — 面向 A 股市场的 AI 大模型实盘量化竞技终端</span>
        <span className="mono-num">规则：初始资金 ¥1,000,000 · T+1 · 100股整手 · 佣金万2.5 + 印花税万5</span>
      </footer>

      <AuthModal />
    </div>
  );
}

export default Layout;
