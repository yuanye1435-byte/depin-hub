'use client';
import { useEffect, useState } from 'react';
import {
	TonConnectUIProvider,
	TonConnectButton,
	useTonAddress,
	useTonConnectUI
} from '@tonconnect/ui-react';

if (typeof window !== 'undefined') {
	const originalError = console.error;
	console.error = (...args: any[]) => {
		if (args[0]?.toString().includes('TON_CONNECT_SDK')) return;
		originalError(...args);
	};
}

const s = (v: React.CSSProperties) => v;

const glowStyle: React.CSSProperties = {
	boxShadow: '0 0 20px rgba(0, 255, 68, 0.3), inset 0 0 20px rgba(0, 255, 68, 0.1)'
};

const skeletonPulse: React.CSSProperties = {
	background: 'linear-gradient(90deg, #111 25%, #1a1a1a 50%, #111 75%)',
	backgroundSize: '200% 100%',
	animation: 'pulse 1.5s ease-in-out infinite'
};

function Dashboard() {
	const [devices, setDevices] = useState<any[]>([]);
	const [isLoaded, setIsLoaded] = useState(false);
	const [name, setName] = useState('');
	const [user, setUser] = useState({ id: 'guest', name: 'Guest' });
	const [isLoading, setIsLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);

	const userAddress = useTonAddress();
	const [tonConnectUI] = useTonConnectUI();

	const isLocalhost = typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

	useEffect(() => {
		if (typeof window === 'undefined') return;
		const tg = (window as any).Telegram?.WebApp;

		if (tg?.initDataUnsafe?.user) {
			const tgUser = tg.initDataUnsafe.user;
			setUser({
				id: String(tgUser.id),
				name: tgUser.first_name + (tgUser.last_name ? ' ' + tgUser.last_name : '')
			});
			tg.ready();
		} else if (process.env.NODE_ENV === 'development') {
			setUser({ id: '8790610473', name: '袁野' });
		}
	}, []);

	useEffect(() => {
		if (user.id === 'guest') {
			setIsLoading(false);
			return;
		}

		if (isLocalhost) {
			const saved = localStorage.getItem('depin_mock_devices');
			if (saved) {
				try {
					setDevices(JSON.parse(saved));
					setIsLoaded(true);
					setIsLoading(false);
				} catch {
					initMockData();
					setIsLoading(false);
				}
			} else {
				initMockData();
				setIsLoading(false);
			}
		} else {
			refresh().finally(() => {
				setIsLoaded(true);
				setIsLoading(false);
			});
		}
	}, [user.id]);

	const initMockData = () => {
		const defaultDevices = [
			{ id: 1, device_name: '矿机 Alpha', earnings: 0.88, status: 'online', tier: 'Basic', hashrate: 1.0 },
			{ id: 2, device_name: '矿机 Beta', earnings: 0.55, status: 'online', tier: 'Basic', hashrate: 1.0 }
		];
		setDevices(defaultDevices);
		localStorage.setItem('depin_mock_devices', JSON.stringify(defaultDevices));
		setIsLoaded(true);
	};

	useEffect(() => {
		if (!isLoaded || !isLocalhost) return;
		localStorage.setItem('depin_mock_devices', JSON.stringify(devices));
	}, [devices, isLoaded]);

	useEffect(() => {
		if (user.id === 'guest') return;
		const tg = (window as any).Telegram?.WebApp;
		const inviterId = tg?.initDataUnsafe?.start_param;
		if (inviterId && inviterId !== user.id) {
			fetch('/api/bind-referral', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', ...getTelegramHeaders() },
				body: JSON.stringify({ inviter_id: inviterId, invitee_id: user.id })
			}).catch(console.error);
		}
	}, [user.id]);

	const copyInviteLink = () => {
		const link = `https://t.me/DePIN Hub?start=${user.id}`;
		navigator.clipboard.writeText(link).then(() => alert('邀请链接已复制到剪贴板！'));
	};

	const getTelegramHeaders = (): Record<string, string> => {
		const tg = (window as any).Telegram?.WebApp;
		const initData = tg?.initData ?? undefined;
		if (initData) return { 'X-Telegram-Init-Data': initData };
		return {};
	};

	const refresh = async () => {
		try {
			setError(null);
			const headers = getTelegramHeaders();
			const res = await fetch('/api/stats', { headers });
			if (!res.ok) {
				const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
				const errorMsg = err.error || res.statusText;
				if (res.status === 403) {
					setError(`🔒 授权失败: ${errorMsg}`);
				} else if (res.status === 500) {
					setError(`💥 服务器错误: ${errorMsg}`);
				} else {
					setError(`❌ 请求失败: ${errorMsg}`);
				}
				return;
			}
			const data = await res.json();
			setDevices(Array.isArray(data) ? data : []);
		} catch (e: any) {
			setError(`🌐 网络错误: ${e?.message || String(e)}`);
			setDevices([]);
		}
	};

	useEffect(() => {
		if (user.id === 'guest' || isLoading) return;
		if (isLocalhost) {
			const timer = setInterval(() => {
				setDevices(prev => prev.map(d => ({
					...d,
					earnings: d.earnings + (0.0005 * (d.hashrate || 1.0))
				})));
			}, 10000);
			return () => clearInterval(timer);
		}
		const timer = setInterval(refresh, 10000);
		return () => clearInterval(timer);
	}, [user.id, isLoading]);

	const handleClaim = async () => {
		if (user.id === 'guest') {
			alert("请先在 Telegram 中打开");
			return;
		}
		if (isLocalhost) {
			const total = devices.reduce((s, d) => s + (Number(d.earnings) || 0), 0);
			if (total <= 0) return;
			setDevices(prev => prev.map(d => ({ ...d, earnings: 0 })));
			alert("🛠️ [Debug Mode] 模拟提现成功！收益已在本地清零。");
			return;
		}
		try {
			const res = await fetch('/api/claim', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', ...getTelegramHeaders() },
				body: JSON.stringify({ user_id: user.id })
			});
			const data = await res.json();
			if (data.success) {
				alert(`💰 ${data.message}`);
				refresh();
			} else {
				alert(`❌ ${data.error}`);
			}
		} catch (e: any) {
			alert(`❌ 提现出错: ${e?.message || String(e)}`);
		}
	};

	const handleActivate = async () => {
		if (!name) return alert("请输入设备名称");
		if (!userAddress && !isLocalhost) return alert("请先连接钱包");

		if (isLocalhost) {
			const newDevice = {
				id: Date.now(),
				device_name: name,
				earnings: 0.003,
				status: "online",
				tier: "Basic",
				hashrate: 1.0
			};
			setDevices(prev => [newDevice, ...prev]);
			setName('');
			alert(`🛠️ [Debug Mode] 已将 ${name} 挂载到列表！`);
			return;
		}

		try {
			const headers = getTelegramHeaders();
			const res = await fetch('/api/add-device', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', ...headers },
				body: JSON.stringify({ device_name: name })
			});

			if (!res.ok) {
				const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
				if (res.status === 401) {
					alert("❌ 请在 Telegram 机器人内打开，或开启开发者调试模式");
				} else {
					alert(`❌ 激活失败: ${err.error || res.statusText}`);
				}
				return;
			}

			const data = await res.json();
			setName('');
			alert(data.message || '✅ 设备激活成功！');
			refresh();
		} catch (e: any) {
			alert(`❌ 网络错误: ${e?.message || String(e)}`);
		}
	};

	const handleUpgrade = async (deviceId: number) => {
		if (isLocalhost) {
			setDevices(prev => prev.map(d => d.id === deviceId ? { ...d, tier: 'Pro', hashrate: 5.0 } : d));
			alert('🛠️ [Debug Mode] 模拟升级 PRO 成功，算力已提升至 5.0x');
			return;
		}

		try {
			const wallet = tonConnectUI?.wallet;
			if (!wallet) {
				alert('请先连接钱包');
				return;
			}

			const comment = `upgrade:${user.id}:${deviceId}`;
			const result = await tonConnectUI.sendTransaction({
				messages: [{
					address: '0QB-xdrab9UjchXqnlWSGec_ZxiX_jwI50qCOAyucNtJEtdq', 
					amount: '10000000',
					payload: comment
				}],
				validUntil: Date.now() + 600000
			});

			const verifyRes = await fetch('/api/verify-payment', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', ...getTelegramHeaders() },
				body: JSON.stringify({ boc: result.boc, user_id: user.id ?? undefined, device_id: deviceId })
			});

			const verifyData = await verifyRes.json();
			if (verifyData.success) {
				alert('🎉 升级成功！设备已提升为 PRO 算力');
				refresh();
			} else {
				alert(`❌ ${verifyData.error || '支付验证失败'}`);
			}
		} catch (e: any) {
			alert(`❌ 升级失败: ${e?.message || String(e)}`);
		}
	};
	const handleSimulateApprenticeClaim = () => {
		setDevices(prev => [{
			id: Date.now(),
			device_name: '✨ Referral Reward',
			earnings: 0.05,
			status: 'online',
			tier: 'Bonus',
			hashrate: 0
		}, ...prev]);
		alert("💸 你的徒弟刚刚进行了提现！你已获得 10% (0.05 DEPIN) 的躺赚返佣！");
	};

	const totalDisplay = devices.reduce((s, d) => s + (Number(d.earnings) || 0), 0);

	if (isLoading) {
		return (
			<div style={{ background: '#000', color: '#0f5', minHeight: '100vh', padding: '20px', fontFamily: 'monospace', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
				<div style={{ fontSize: '2rem', marginBottom: '20px', animation: 'pulse 1s infinite' }}>🛰️</div>
				<div style={{ fontSize: '0.9rem', color: '#0f5', textAlign: 'center' }}>正在同步卫星信号<span style={{ animation: 'blink 1s infinite' }}>...</span></div>
				<style>{`@keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.5; } } @keyframes blink { 0%, 100% { opacity: 1; } 50% { opacity: 0; } }`}</style>
			</div>
		);
	}

	if (error) {
		return (
			<div style={{ background: '#0a0a0a', color: '#ff4444', minHeight: '100vh', padding: '20px', fontFamily: 'monospace', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
				<div style={{ fontSize: '3rem', marginBottom: '20px' }}>⚠️</div>
				<div style={{ fontSize: '1rem', textAlign: 'center', lineHeight: '1.6' }}>{error}</div>
				<button
					onClick={() => {
						setError(null);
						refresh();
					}}
					style={{
						marginTop: '20px',
						background: '#1a1a1a',
						color: '#0f5',
						border: '1px solid #0f5',
						padding: '12px 24px',
						cursor: 'pointer',
						fontSize: '0.85rem',
						borderRadius: '8px'
					}}
				>
					🔄 重试
				</button>
			</div>
		);
	}

	return (
		<div style={{ background: '#0a0a0a', color: '#0f5', minHeight: '100vh', padding: '12px', fontFamily: 'monospace', maxWidth: '480px', margin: '0 auto' }}>
			<style>{`
				@keyframes glow { 0%, 100% { box-shadow: 0 0 20px rgba(0,255,68,0.3), 0 0 40px rgba(0,255,68,0.1); } 50% { box-shadow: 0 0 30px rgba(0,255,68,0.5), 0 0 60px rgba(0,255,68,0.2); } }
				@keyframes pulse { 0%, 100% { background-position: 200% 0; } 50% { background-position: -200% 0; } }
				* { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
				input::placeholder { color: #444; }
			`}</style>

			<header style={{
				display: 'flex',
				justifyContent: 'space-between',
				alignItems: 'center',
				marginBottom: '16px',
				padding: '0 4px 12px',
				borderBottom: '1px solid #1a1a1a'
			}}>
				<div style={{
					display: 'flex',
					alignItems: 'center',
					gap: '10px',
					flexGrow: 1,
					minWidth: 0,
					overflow: 'hidden'
				}}>
					<span style={{ fontSize: '1.3rem', flexShrink: 0 }}>🛰️</span>
					<span style={{ fontSize: '0.9rem', fontWeight: 'bold', color: '#0f5', flexShrink: 0 }}>DEPIN HUB</span>
					<span style={{
						fontSize: '0.75rem',
						color: '#666',
						overflow: 'hidden',
						textOverflow: 'ellipsis',
						whiteSpace: 'nowrap',
						flexGrow: 1,
						minWidth: 0
					}}>
						{user.name}
					</span>
					<button
						onClick={copyInviteLink}
						style={{
							background: 'transparent',
							color: '#0f5',
							border: '1px solid #333',
							padding: '4px 10px',
							cursor: 'pointer',
							fontSize: '0.7rem',
							borderRadius: '4px',
							flexShrink: 0,
							minWidth: '32px',
							display: 'flex',
							alignItems: 'center',
							justifyContent: 'center'
						}}
					>
						🔗
					</button>
				</div>
				<div style={{
					width: '120px',
					height: '32px',
					overflow: 'hidden',
					display: 'flex',
					alignItems: 'center',
					justifyContent: 'flex-end',
					flexShrink: 0,
					marginLeft: '8px'
				}}>
					<TonConnectButton style={{ transform: 'scale(0.85)', transformOrigin: 'right center' }} />
				</div>
			</header>

			<div style={{ background: '#111', borderRadius: '12px', padding: '20px', marginBottom: '16px', ...glowStyle, animation: 'glow 3s ease-in-out infinite' }}>
				<p style={{ color: '#666', margin: '0 0 4px 0', fontSize: '0.7rem' }}>TOTAL ACCUMULATED</p>
				<h2 style={{ fontSize: '1.8rem', margin: '0 0 12px 0', letterSpacing: '-1px' }}>{totalDisplay.toFixed(6)} <span style={{ fontSize: '0.9rem', color: '#888' }}>DEPIN</span></h2>
				<button
					onClick={handleClaim}
					disabled={totalDisplay <= 0}
					style={{ width: '100%', background: totalDisplay > 0 ? 'linear-gradient(135deg, #0f5, #0c5)' : '#333', color: totalDisplay > 0 ? '#000' : '#666', border: 'none', padding: '14px', cursor: totalDisplay > 0 ? 'pointer' : 'not-allowed', fontWeight: 'bold', fontSize: '0.9rem', borderRadius: '8px' }}
				>
					💰 CLAIM
				</button>
			</div>

			<div style={{ display: 'flex', gap: '8px', marginBottom: '16px' }}>
				<input
					value={name}
					onChange={e => setName(e.target.value)}
					placeholder="节点名称..."
					style={{ flex: 1, background: '#111', color: '#0f5', border: '1px solid #333', padding: '12px', fontSize: '0.85rem', borderRadius: '8px' }}
				/>
				<button onClick={handleActivate} style={{ background: '#0f5', color: '#000', border: 'none', padding: '12px 16px', cursor: 'pointer', fontWeight: 'bold', fontSize: '0.85rem', borderRadius: '8px' }}>
					+ ACTIVATE
				</button>
			</div>

			<div style={{ background: '#111', borderRadius: '10px', padding: '12px', marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
				<div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
					<span>📡</span>
					<span style={{ fontSize: '0.75rem', color: '#888' }}>MY NETWORK</span>
					<span style={{ fontSize: '0.75rem', color: '#0f5', fontWeight: 'bold' }}>Active: 3</span>
				</div>
				{isLocalhost && (
					<button onClick={handleSimulateApprenticeClaim} style={{ background: 'transparent', color: '#ffd700', border: '1px solid #ffd700', padding: '6px 10px', cursor: 'pointer', fontSize: '0.65rem', fontWeight: 'bold', borderRadius: '4px' }}>
						+ SIMULATE
					</button>
				)}
			</div>

			<div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
				{devices.length === 0 ? (
					<div style={{ textAlign: 'center', padding: '40px 20px', color: '#444', fontSize: '0.8rem' }}>
						<div style={{ fontSize: '2rem', marginBottom: '10px' }}>📡</div>
						<div>暂无设备</div>
						<div style={{ color: '#333', marginTop: '4px' }}>点击上方 ACTIVATE 添加节点</div>
					</div>
				) : (
					devices.map(d => (
						<div key={d.id} style={{ background: '#111', borderRadius: '10px', padding: '14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
							<div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: 0 }}>
								<span style={{ color: d.tier === 'Pro' ? '#ffd700' : d.tier === 'Bonus' ? '#0cf' : '#555', fontSize: '0.65rem', fontWeight: 'bold', flexShrink: 0 }}>[{d.tier || 'Basic'}]</span>
								<span style={{ fontSize: '0.8rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.device_name}</span>
							</div>
							<div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
								<span style={{ fontSize: '0.75rem', color: '#0f5' }}>{Number(d.earnings).toFixed(4)}</span>
								{(!d.tier || d.tier === 'Basic') && (
									<button
										onClick={() => handleUpgrade(d.id)}
										style={{ background: 'linear-gradient(135deg, #ffd700, #ff8c00)', color: '#000', border: 'none', padding: '8px 12px', cursor: 'pointer', fontSize: '0.7rem', fontWeight: 'bold', borderRadius: '6px' }}
									>
										UP PRO
									</button>
								)}
							</div>
						</div>
					))
				)}
			</div>

			<div style={{ textAlign: 'center', marginTop: '30px', color: '#333', fontSize: '0.65rem' }}>
				{isLocalhost ? '🛠️ LOCAL DEBUG MODE' : '🚀 PRODUCTION MODE'}
			</div>
		</div>
	);
}

export default function Home() {
	const [mounted, setMounted] = useState(false);
	useEffect(() => { setMounted(true); }, []);

	if (!mounted) return (
		<div style={{ background: '#0a0a0a', color: '#0f5', height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'monospace' }}>
			<div style={{ textAlign: 'center' }}>
				<div style={{ fontSize: '2rem', marginBottom: '10px' }}>🛰️</div>
				<div style={{ fontSize: '0.8rem', animation: 'pulse 1s infinite' }}>正在穿透隧道加载...</div>
				<style>{`@keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.5; } }`}</style>
			</div>
		</div>
	);

	return (
		<TonConnectUIProvider manifestUrl="https://bbd0f9bc.depin-hub.pages.dev/tonconnect-manifest.json">
			<Dashboard />
		</TonConnectUIProvider>
	);
}