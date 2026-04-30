'use client';
import { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import {
	TonConnectUIProvider,
	TonConnectButton,
	useTonAddress,
	useTonConnectUI
} from '@tonconnect/ui-react';
import WithdrawModal from '../components/WithdrawModal';
import UpgradePro from '../components/UpgradePro';
import CommissionPanel from '../components/CommissionPanel';

if (typeof window !== 'undefined') {
	const originalError = console.error;
	console.error = (...args: any[]) => {
		if (args[0]?.toString().includes('TON_CONNECT_SDK')) return;
		originalError(...args);
	};
}

const CACHE_KEYS = ['depin_user', 'depin_mock_devices', 'depin_withdraw_wallet', 'last_tg_user_id'];

function clearAllBusinessCache() {
	if (typeof window === 'undefined') return;
	CACHE_KEYS.forEach(k => { try { localStorage.removeItem(k); } catch {} });
	const toDelete: string[] = [];
	for (let i = 0; i < localStorage.length; i++) {
		try {
			const key = localStorage.key(i);
			if (key?.startsWith('depin_user_') || key?.startsWith('depin_wallet_')) toDelete.push(key);
		} catch {}
	}
	toDelete.forEach(k => { try { localStorage.removeItem(k); } catch {} });
}

const glowStyle: React.CSSProperties = {
	boxShadow: '0 0 20px rgba(0, 255, 68, 0.3), inset 0 0 20px rgba(0, 255, 68, 0.1)'
};

function Dashboard() {
	const [devices, setDevices] = useState<any[]>([]);
	const [isLoaded, setIsLoaded] = useState(false);
	const [name, setName] = useState('');
	const [balance, setBalance] = useState(0);
	const [isPro, setIsPro] = useState(false);
	const [user, setUser] = useState(() => {
		if (typeof window === 'undefined') return { id: 'guest', name: 'Guest' };
		try {
			const cached = localStorage.getItem('depin_user');
			if (cached) {
				const parsed = JSON.parse(cached);
				if (parsed && parsed.id && parsed.id !== 'guest') {
					console.log('[Auth] Loaded from cache:', parsed.id);
					return parsed;
				}
			}
		} catch (e) { console.warn('[Auth] cache error:', e); }
		return { id: 'guest', name: 'Guest' };
	});
	const [isLoading, setIsLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [upgradingId, setUpgradingId] = useState<number | null>(null);
	const [isUpgrading, setIsUpgrading] = useState(false);
	const [teamStats, setTeamStats] = useState({ invitee_count: 0, total_contributed: 0 });
	const [miningStatus, setMiningStatus] = useState({ total_mining_power: 0, device_count: 0, devices: [] });
	const [prevBalance, setPrevBalance] = useState(0);
	const [balanceFlash, setBalanceFlash] = useState(false);
	const [earnings, setEarnings] = useState<any[]>([]);
	const [earningsLoading, setEarningsLoading] = useState(false);
	const [activeTab, setActiveTab] = useState<'devices' | 'leaderboard' | 'tasks'>('devices');
	const [leaderboard, setLeaderboard] = useState<any[]>([]);
	const [myRank, setMyRank] = useState<number | null>(null);
	const [leaderboardLoading, setLeaderboardLoading] = useState(false);
	const [tasks, setTasks] = useState<any[]>([]);
	const [tasksLoading, setTasksLoading] = useState(false);
	const [verifyingTasks, setVerifyingTasks] = useState<Set<number>>(new Set());
	const [taskProcessing, setTaskProcessing] = useState<Set<number>>(new Set());
	const [showWithdrawModal, setShowWithdrawModal] = useState(false);
	const [isBinding, setIsBinding] = useState(false);
	const upgradedDevices = useRef<Set<string>>(new Set());

	const userAddress = useTonAddress();
	const [tonConnectUI] = useTonConnectUI();
	const isLocalhost = typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
	const userSwitchHandled = useRef(false);

	const initAuth = async () => {
		if (typeof window === 'undefined') { setIsLoading(false); return; }
		const tg = (window as any).Telegram?.WebApp;
		if (!tg) {
			console.log('[Auth] No Telegram SDK, fallback to cache');
			if (user.id === 'guest' && process.env.NODE_ENV === 'development') {
				const debugUser = { id: '8790610473', name: '袁野' };
				setUser(debugUser);
				localStorage.setItem('depin_user', JSON.stringify(debugUser));
			}
			setIsLoading(false);
			return;
		}
		for (let attempt = 1; attempt <= 30; attempt++) {
			const tgUser = tg?.initDataUnsafe?.user;
			if (tgUser && tgUser.id) {
				const userId = String(tgUser.id);
				const userName = tgUser.first_name + (tgUser.last_name ? ' ' + tgUser.last_name : '');
				const newUser = { id: userId, name: userName };

				try {
					const lastTgUserId = localStorage.getItem('last_tg_user_id');
					if (lastTgUserId && lastTgUserId !== userId) {
						console.warn(`[Auth] User switched: was ${lastTgUserId}, now ${userId}. Disconnecting TonConnect...`);
						try {
							await tonConnectUI?.disconnect();
							console.log('[Auth] TonConnect disconnected successfully');
						} catch (dcErr: any) {
							console.warn('[Auth] Disconnect error:', dcErr?.message);
						}
						clearAllBusinessCache();
						setDevices([]);
						setBalance(0);
						setIsPro(false);
						setTeamStats({ invitee_count: 0, total_contributed: 0 });
						setLeaderboard([]);
						setMyRank(null);
						setTasks([]);
						upgradedDevices.current.clear();
						userSwitchHandled.current = false;
						console.log('[Auth] All business cache cleared');
					}
				} catch (e) { console.warn('[Auth] switch check error:', e); }

				console.log(`[Auth] TG User ID: ${userId}`);
				localStorage.setItem('depin_user', JSON.stringify(newUser));
				localStorage.setItem('last_tg_user_id', userId);
				setUser(newUser);
				tg.ready();
				return;
			}
			await new Promise(r => setTimeout(r, 100));
		}
		console.log('[Auth] Timeout, fallback');
		if (process.env.NODE_ENV === 'development') {
			const debugUser = { id: '8790610473', name: '袁野' };
			setUser(debugUser);
			localStorage.setItem('depin_user', JSON.stringify(debugUser));
			localStorage.setItem('last_tg_user_id', debugUser.id);
		}
	};

	useEffect(() => { initAuth(); }, []);

	useEffect(() => {
		if (user.id === 'guest') { setIsLoading(false); return; }
		if (isLocalhost) {
			const saved = localStorage.getItem('depin_mock_devices');
			if (saved) {
				try { setDevices(JSON.parse(saved)); setIsLoaded(true); setIsLoading(false); }
				catch { initMockData(); setIsLoading(false); }
			} else { initMockData(); setIsLoading(false); }
		} else {
			setTimeout(() => { refresh().finally(() => { setIsLoaded(true); setIsLoading(false); }); }, 500);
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
		const startParam = tg?.initDataUnsafe?.start_param;
		if (startParam && startParam.startsWith('ref_')) {
			const inviterId = startParam.replace('ref_', '');
			if (inviterId && inviterId !== user.id) {
				fetch('/api/bind-referral', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json', ...getTelegramHeaders() },
					body: JSON.stringify({ inviter_id: inviterId, invitee_id: user.id })
				}).catch(console.error);
			}
		}
	}, [user.id]);

	const copyInviteLink = () => {
		const link = `https://t.me/DePINHub_bot/app?startapp=ref_${user.id}`;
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
			const res = await fetch(`/api/stats?t=${Date.now()}`, { headers, cache: 'no-store' });
			if (!res.ok) {
				const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
				setError(` ${err.error || res.statusText}`);
				return;
			}
			const data = await res.json();
			const deviceList = Array.isArray(data.devices) ? data.devices : data;
			const protectedData = deviceList.map((d: any) => {
				if (upgradedDevices.current.has(String(d.id))) return { ...d, tier: 'Pro', hashrate: 5.0 };
				return d;
			});
			setDevices(protectedData);
			if (data.team) setTeamStats(data.team);
			if (data.balance !== undefined) {
				const newBalance = data.balance;
				if (newBalance > prevBalance && prevBalance > 0) {
					setBalanceFlash(true);
					setTimeout(() => setBalanceFlash(false), 1500);
				}
				setPrevBalance(newBalance);
				setBalance(newBalance);
			}
			if (data.is_pro !== undefined) setIsPro(data.is_pro);
		} catch (e: any) { setError(` 网络错误: ${e?.message || String(e)}`); setDevices([]); }
	};

	const fetchMiningStatus = async () => {
		if (isLocalhost) return;
		try {
			const res = await fetch(`/api/mining-status?t=${Date.now()}`, { headers: getTelegramHeaders(), cache: 'no-store' });
			if (res.ok) {
				const data = await res.json();
				setMiningStatus({ total_mining_power: data.total_mining_power || 0, device_count: data.device_count || 0, devices: data.devices || [] });
			}
		} catch (e) { console.error('矿机状态加载失败:', e); }
	};

	const fetchLeaderboard = async () => {
		if (leaderboardLoading || isLocalhost) return;
		setLeaderboardLoading(true);
		try {
			const res = await fetch(`/api/leaderboard?t=${Date.now()}`, { headers: getTelegramHeaders(), cache: 'no-store' });
			if (res.ok) {
				const data = await res.json();
				setLeaderboard(data.leaderboard || []);
				setMyRank(data.my_rank || null);
			}
		} catch (e) { console.error('排行榜加载失败:', e); }
		finally { setLeaderboardLoading(false); }
	};

	const fetchTasks = async () => {
		if (tasksLoading || isLocalhost) return;
		setTasksLoading(true);
		try {
			const res = await fetch(`/api/tasks?t=${Date.now()}`, { headers: getTelegramHeaders(), cache: 'no-store' });
			if (res.ok) { const data = await res.json(); setTasks(data.tasks || []); }
		} catch (e) { console.error('任务加载失败:', e); }
		finally { setTasksLoading(false); }
	};

	const handleTaskStart = (task: any) => {
		if (task.is_completed || verifyingTasks.has(task.id)) return;
		if (task.link) {
			const tg = (window as any).Telegram?.WebApp;
			if (tg?.openLink) tg.openLink(task.link);
			else window.open(task.link, '_blank');
		}
		setVerifyingTasks(prev => new Set(prev).add(task.id));
	};

	const handleTaskVerify = async (task: any) => {
		if (taskProcessing.has(task.id)) return;
		setTaskProcessing(prev => new Set(prev).add(task.id));
		try {
			await new Promise(r => setTimeout(r, 1000));
			const res = await fetch('/api/tasks', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', ...getTelegramHeaders() },
				body: JSON.stringify({ task_id: task.id })
			});
			const data = await res.json();
			if (data.success) {
				alert(` ${data.message}`);
				setTasks(prev => prev.map(t => t.id === task.id ? { ...t, is_completed: true } : t));
				refresh();
			} else if (data.already_completed) {
				setTasks(prev => prev.map(t => t.id === task.id ? { ...t, is_completed: true } : t));
			} else { alert(`❌ ${data.error}`); }
		} catch (e: any) { alert(`❌ 验证失败: ${e?.message}`); }
		finally {
			setTaskProcessing(prev => { const n = new Set(prev); n.delete(task.id); return n; });
			setVerifyingTasks(prev => { const n = new Set(prev); n.delete(task.id); return n; });
		}
	};

	const handleSimulateTask = (taskId: number) => {
		setTaskProcessing(prev => new Set(prev).add(taskId));
		setTimeout(() => {
			setTasks(prev => prev.map(t => t.id === taskId ? { ...t, is_completed: true } : t));
			setDevices(d => d.map(dev => ({ ...dev, hashrate: (dev.hashrate || 1.0) + 0.5 })));
			alert(' 任务完成！获得 +0.5 算力');
			setTaskProcessing(prev => { const n = new Set(prev); n.delete(taskId); return n; });
		}, 1000);
	};

	useEffect(() => {
		if (!isLoaded || user.id === 'guest') return;
		if (activeTab === 'leaderboard' && !isLocalhost) fetchLeaderboard();
		if (activeTab === 'tasks' && !isLocalhost) fetchTasks();
	}, [activeTab, isLoaded]);

	const fetchEarnings = async () => {
		setEarningsLoading(true);
		try {
			const res = await fetch(`/api/earnings-history?t=${Date.now()}`, { headers: getTelegramHeaders(), cache: 'no-store' });
			if (res.ok) {
				const data = await res.json();
				setEarnings(Array.isArray(data) ? data.slice(0, 10) : []);
			}
		} catch (e) { console.error('收益流水加载失败:', e); }
		finally { setEarningsLoading(false); }
	};

	useEffect(() => {
		if (user.id === 'guest' || isLoading) return;
		if (isLocalhost) {
			const timer = setInterval(() => {
				setDevices(prev => prev.map(d => ({ ...d, earnings: d.earnings + (0.0005 * (d.hashrate || 1.0)) })));
				setBalance(prev => {
					const newBal = prev + 0.001;
					if (prev > 0) {
						setBalanceFlash(true);
						setTimeout(() => setBalanceFlash(false), 1500);
					}
					setPrevBalance(newBal);
					return newBal;
				});
			}, 10000);
			return () => clearInterval(timer);
		}
		fetchMiningStatus();
		fetchEarnings();
		const mineTimer = setInterval(fetchMiningStatus, 30000);
		const earningsTimer = setInterval(fetchEarnings, 30000);
		const timer = setInterval(refresh, 10000);
		return () => { clearInterval(timer); clearInterval(mineTimer); clearInterval(earningsTimer); };
	}, [user.id, isLoading]);

	const handleClaim = async () => {
		if (user.id === 'guest') { alert("请先在 Telegram 中打开"); return; }
		if (!userAddress && !isLocalhost) { alert("请先连接 TON 钱包"); return; }
		if (isLocalhost) {
			const total = devices.reduce((s, d) => s + (Number(d.earnings) || 0), 0);
			if (total <= 0) return;
			setDevices(prev => prev.map(d => ({ ...d, earnings: 0 })));
			alert("🛠️ [Debug] 模拟提现成功！");
			return;
		}
		try {
			const res = await fetch('/api/claim', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', ...getTelegramHeaders() },
				body: JSON.stringify({ user_id: user.id, userAddress })
			});
			const data = await res.json();
			if (data.success) { alert(`💰 ${data.message}`); refresh(); }
			else alert(`❌ ${data.error}`);
		} catch (e: any) { alert(`❌ ${e?.message || String(e)}`); }
	};

	const handleActivate = async () => {
		if (!name) return alert("请输入设备名称");
		if (!userAddress && !isLocalhost) return alert("请先连接钱包");
		if (isLocalhost) {
			const newDevice = { id: Date.now(), device_name: name, earnings: 0.003, status: "online", tier: "Basic", hashrate: 1.0 };
			setDevices(prev => [newDevice, ...prev]);
			setName('');
			alert(`🛠️ [Debug] 已添加 ${name}`);
			return;
		}
		try {
			const res = await fetch('/api/add-device', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', ...getTelegramHeaders() },
				body: JSON.stringify({ device_name: name })
			});
			if (!res.ok) { const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` })); alert(`❌ ${err.error || res.statusText}`); return; }
			const data = await res.json();
			setName('');
			alert(data.message || '✅ 设备激活成功！');
			refresh();
		} catch (e: any) { alert(` ${e?.message || String(e)}`); }
	};

	const handleUpgrade = async (deviceId: number) => {
		if (user.id === 'guest') { alert('请在 Telegram 中打开'); return; }
		if (isUpgrading) { alert('正在处理中...'); return; }
		if (isLocalhost) {
			setDevices(prev => prev.map(d => d.id === deviceId ? { ...d, tier: 'Pro', hashrate: 5.0 } : d));
			alert('🛠️ [Debug] 模拟升级 PRO 成功');
			return;
		}
		setUpgradingId(deviceId);
		setIsUpgrading(true);
		try {
			const wallet = tonConnectUI?.wallet;
			if (!wallet) { alert('请先连接钱包'); return; }
			const result = await tonConnectUI.sendTransaction({
				messages: [{ address: '0QB-xdrab9UjchXqnlWSGec_ZxiX_jwI50qCOAyucNtJEtdq', amount: '10000000' }],
				validUntil: Date.now() + 600000
			});
			const tg = (window as any).Telegram?.WebApp;
			const userId = tg?.initDataUnsafe?.user?.id ? String(tg.initDataUnsafe.user.id) : user.id;
			const verifyRes = await fetch('/api/verify-payment', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', ...getTelegramHeaders() },
				body: JSON.stringify({ boc: result.boc, user_id: userId, device_id: deviceId })
			});
			const verifyData = await verifyRes.json();
			if (verifyData.success) {
				alert('🎉 升级成功！');
				upgradedDevices.current.add(String(deviceId));
				setDevices(prev => prev.map(d => d.id === deviceId ? { ...d, tier: 'Pro', hashrate: 5.0 } : d));
				setTimeout(() => refresh(), 2000);
			} else alert(`❌ ${verifyData.error || '验证失败'}`);
		} catch (e: any) { alert(`❌ ${e?.message || String(e)}`); }
		finally { setUpgradingId(null); setIsUpgrading(false); }
	};

	const handleSimulateApprenticeClaim = () => {
		setDevices(prev => [{ id: Date.now(), device_name: '✨ Referral Reward', earnings: 0.05, status: 'online', tier: 'Bonus', hashrate: 0 }, ...prev]);
		alert("💸 徒弟提现！获得 10% 返佣 (0.05 DEPIN)");
	};

	const walletConnected = !!userAddress;
	const [walletOwnership, setWalletOwnership] = useState<'none' | 'self' | 'other'>('none');

	const checkWalletOwnership = useCallback(async () => {
		if (!userAddress) {
			setWalletOwnership('none');
			return;
		}
		try {
			const res = await fetch(`/api/check-wallet?addr=${encodeURIComponent(userAddress)}`, {
				headers: getTelegramHeaders(),
				cache: 'no-store'
			});
			if (res.ok) {
				const data = await res.json();
				setWalletOwnership(data.ownership || 'none');
			} else {
				setWalletOwnership('none');
			}
		} catch (e) {
			console.error('检查钱包归属失败:', e);
			setWalletOwnership('none');
		}
	}, [userAddress]);

	useEffect(() => { checkWalletOwnership(); }, [checkWalletOwnership]);

	const isWalletConflict = walletOwnership === 'other';
	const isWalletReady = walletOwnership === 'self';
	const totalDisplay = balance;

	const handleBindWallet = useCallback(async () => {
		if (!userAddress) return;
		setIsBinding(true);
		try {
			const res = await fetch('/api/bind-wallet', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', ...getTelegramHeaders() },
				body: JSON.stringify({ wallet_address: userAddress })
			});
			const data = await res.json();
			if (data.success) {
				setWalletOwnership('self');
				refresh();
			} else {
				alert(`❌ ${data.error}`);
				if (data.error?.includes('其他账号占用')) setWalletOwnership('other');
			}
		} catch (e: any) {
			alert(`❌ ${e?.message || String(e)}`);
		} finally {
			setIsBinding(false);
		}
	}, [userAddress]);

	const handleUnbind = useCallback(async () => {
		if (!userAddress) return;
		if (!confirm('确定要解绑该钱包吗？解绑后需要重新绑定才能提现。')) return;
		setIsBinding(true);
		try {
			const res = await fetch('/api/unbind-wallet', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', ...getTelegramHeaders() },
				body: JSON.stringify({ wallet_address: userAddress })
			});
			const data = await res.json();
			if (data.success) {
				setWalletOwnership('none');
				refresh();
			} else {
				alert(`❌ ${data.error}`);
			}
		} catch (e: any) {
			alert(`❌ ${e?.message || String(e)}`);
		} finally {
			setIsBinding(false);
		}
	}, [userAddress]);

	const MIN_WITHDRAW = 0.1;
	const FEE = 0.02;

	const canWithdraw = isWalletReady && walletConnected && totalDisplay >= MIN_WITHDRAW;

	const getTrophyIcon = (rank: number) => {
		if (rank === 1) return '🥇';
		if (rank === 2) return '🥈';
		if (rank === 3) return '🥉';
		return `#${rank}`;
	};
	const getRankColor = (rank: number) => {
		if (rank === 1) return '#ffd700';
		if (rank === 2) return '#c0c0c0';
		if (rank === 3) return '#cd7f32';
		return '#0f5';
	};
	const getRankBg = (rank: number) => {
		if (rank === 1) return 'linear-gradient(135deg, rgba(255,215,0,0.15), rgba(255,215,0,0.05))';
		if (rank === 2) return 'linear-gradient(135deg, rgba(192,192,192,0.15), rgba(192,192,192,0.05))';
		if (rank === 3) return 'linear-gradient(135deg, rgba(205,127,50,0.15), rgba(205,127,50,0.05))';
		return '#111';
	};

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
				<button onClick={() => { setError(null); refresh(); }} style={{ marginTop: '20px', background: '#1a1a1a', color: '#0f5', border: '1px solid #0f5', padding: '12px 24px', cursor: 'pointer', fontSize: '0.85rem', borderRadius: '8px' }}>🔄 重试</button>
			</div>
		);
	}

	return (
		<div style={{ background: '#0a0a0a', color: '#0f5', minHeight: '100vh', padding: '12px', fontFamily: 'monospace', maxWidth: '480px', margin: '0 auto' }}>
			<style>{`
				@keyframes glow { 0%, 100% { box-shadow: 0 0 20px rgba(0,255,68,0.3), 0 0 40px rgba(0,255,68,0.1); } 50% { box-shadow: 0 0 30px rgba(0,255,68,0.5), 0 0 60px rgba(0,255,68,0.2); } }
				@keyframes pulse { 0%, 100% { background-position: 200% 0; } 50% { background-position: -200% 0; } }
				@keyframes balanceFlash { 0% { color: #0f5; text-shadow: none; transform: scale(1); } 20% { color: #00ff55; text-shadow: 0 0 20px #0f5, 0 0 40px #0f5; transform: scale(1.03) translateY(-4px); } 100% { color: #0f5; text-shadow: none; transform: scale(1) translateY(0); } }
				@keyframes miningPulse { 0%, 100% { opacity: 1; transform: rotate(0deg); } 50% { opacity: 0.6; transform: rotate(180deg); } }
				@keyframes breathingLight { 0%, 100% { box-shadow: 0 0 8px rgba(0,255,85,0.2); } 50% { box-shadow: 0 0 24px rgba(0,255,85,0.5), 0 0 48px rgba(0,255,85,0.15); } }
				@keyframes floatUp { 0% { opacity: 0; transform: translateY(8px); } 100% { opacity: 1; transform: translateY(0); } }
				* { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
				input::placeholder { color: #444; }
			`}</style>

			<header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', padding: '0 4px 12px', borderBottom: '1px solid #1a1a1a' }}>
				<div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexGrow: 1, minWidth: 0, overflow: 'hidden' }}>
					<span style={{ fontSize: '1.3rem', flexShrink: 0 }}>🛰️</span>
					<span style={{ fontSize: '0.9rem', fontWeight: 'bold', color: '#0f5', flexShrink: 0 }}>DEPIN HUB</span>
					<span style={{ fontSize: '0.75rem', color: '#666', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flexGrow: 1, minWidth: 0 }}>{user.name}</span>
					{isPro && (
						<span style={{ background: 'linear-gradient(135deg, #ffd700, #ff8c00)', color: '#000', fontSize: '0.65rem', fontWeight: 'bold', padding: '2px 8px', borderRadius: '4px', flexShrink: 0, boxShadow: '0 0 10px rgba(255,215,0,0.5)' }}>PRO</span>
					)}
					<button onClick={copyInviteLink} style={{ background: 'transparent', color: '#0f5', border: '1px solid #333', padding: '4px 10px', cursor: 'pointer', fontSize: '0.7rem', borderRadius: '4px', flexShrink: 0, minWidth: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>🔗</button>
				</div>
				<div style={{ width: '120px', height: '32px', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'flex-end', flexShrink: 0, marginLeft: '8px' }}>
					<TonConnectButton style={{ transform: 'scale(0.85)', transformOrigin: 'right center' }} />
				</div>
			</header>

			<div style={{ background: '#111', borderRadius: '12px', padding: '20px', marginBottom: '16px', ...glowStyle, animation: 'glow 3s ease-in-out infinite' }}>
				<div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px', gap: '10px' }}>
					<p style={{ color: '#666', margin: 0, fontSize: '0.7rem', flex: 1 }}>TOTAL ACCUMULATED</p>
					<div style={{ display: 'flex', gap: '8px', flexShrink: 0 }}>
						<button
							onClick={() => setShowWithdrawModal(true)}
							disabled={!canWithdraw}
							style={{
								background: canWithdraw ? 'linear-gradient(135deg, #ffd700, #ff8c00)' : '#333',
								color: canWithdraw ? '#000' : '#666',
								border: 'none',
								padding: '6px 14px',
								cursor: canWithdraw ? 'pointer' : 'not-allowed',
								fontWeight: 'bold',
								fontSize: '0.7rem',
								borderRadius: '6px',
								fontFamily: 'monospace'
							}}
						>
							💸 WITHDRAW
						</button>
						{isWalletReady && (
							<button
								onClick={handleUnbind}
								disabled={isBinding}
								style={{
									background: isBinding ? '#444' : 'linear-gradient(135deg, #ff4444, #cc0000)',
									color: isBinding ? '#888' : '#fff',
									border: 'none',
									padding: '6px 14px',
									cursor: isBinding ? 'not-allowed' : 'pointer',
									fontWeight: 'bold',
									fontSize: '0.65rem',
									borderRadius: '6px',
									fontFamily: 'monospace'
								}}
							>
								⚠️ 解绑
							</button>
						)}
					</div>
				</div>
				{isWalletConflict && (
					<div style={{
						background: '#1a0000', borderRadius: '8px', padding: '10px 14px',
						marginBottom: '8px', border: '1px solid #ff4444', textAlign: 'center'
					}}>
						<p style={{ color: '#ff4444', margin: 0, fontSize: '0.65rem', fontWeight: 'bold', lineHeight: '1.5' }}>
							⚠️ 钱包冲突：该地址已被其他用户绑定
						</p>
					</div>
				)}
				{walletConnected && !isWalletReady && !isWalletConflict && (
					<button
						onClick={handleBindWallet}
						disabled={isBinding}
						style={{
							width: '100%', background: isBinding ? '#333' : 'linear-gradient(135deg, #ff8c00, #ff6a00)',
							color: isBinding ? '#666' : '#fff',
							border: 'none', padding: '12px', marginBottom: '8px',
							cursor: isBinding ? 'not-allowed' : 'pointer',
							fontWeight: 'bold', fontSize: '0.75rem', borderRadius: '8px',
							fontFamily: 'monospace', letterSpacing: '1px',
							boxShadow: isBinding ? 'none' : '0 0 15px rgba(255,140,0,0.3)',
							transition: 'all 0.2s ease'
						}}
					>
						{isBinding ? '⏳ 绑定中...' : '🚀 将此钱包绑定到本账号'}
					</button>
				)}
				{!walletConnected && !isLocalhost && (
					<div style={{
						background: '#001a1a', borderRadius: '8px', padding: '10px 14px',
						marginBottom: '8px', border: '1px solid #4a9eff', textAlign: 'center'
					}}>
						<p style={{ color: '#4a9eff', margin: 0, fontSize: '0.65rem', fontWeight: 'bold' }}>
							🔵 请先连接 TON 钱包
						</p>
					</div>
				)}
				<h2 style={{ fontSize: '1.8rem', margin: '0 0 12px 0', letterSpacing: '-1px', animation: balanceFlash ? 'balanceFlash 1.5s ease-out' : 'none', transition: 'all 0.3s ease' }}>{totalDisplay.toFixed(6)} <span style={{ fontSize: '0.9rem', color: '#888' }}>DEPIN</span></h2>
				<div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '12px', fontSize: '0.55rem', color: '#444', fontFamily: 'monospace' }}>
					<span>手续费: {FEE.toFixed(2)} DEPIN</span>
					<span>最低提现: {MIN_WITHDRAW.toFixed(1)} DEPIN</span>
				</div>
				<button onClick={handleClaim} disabled={totalDisplay <= 0} style={{ width: '100%', background: totalDisplay > 0 ? 'linear-gradient(135deg, #0f5, #0c5)' : '#333', color: totalDisplay > 0 ? '#000' : '#666', border: 'none', padding: '14px', cursor: totalDisplay > 0 ? 'pointer' : 'not-allowed', fontWeight: 'bold', fontSize: '0.9rem', borderRadius: '8px' }}>💰 CLAIM</button>
			</div>

			{miningStatus.device_count > 0 && (() => {
				const breathSpeed = Math.max(1.5, 4 - miningStatus.total_mining_power * 2);
				return (
					<>
						<div style={{ background: '#111', borderRadius: '12px', padding: '16px', marginBottom: '16px', border: '1px solid #0f5', display: 'flex', alignItems: 'center', gap: '14px', animation: `breathingLight ${breathSpeed}s ease-in-out infinite` }}>
							<div style={{ fontSize: '1.5rem', animation: `miningPulse ${breathSpeed}s linear infinite`, flexShrink: 0 }}>⚙️</div>
							<div style={{ flex: 1, minWidth: 0 }}>
								<div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
									<span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#0f5', display: 'inline-block', animation: `pulse ${breathSpeed}s infinite`, boxShadow: '0 0 8px #0f5' }} />
									<span style={{ color: '#0f5', fontSize: '0.7rem', fontWeight: 'bold', letterSpacing: '1px', fontFamily: 'monospace' }}>MINING ACTIVE</span>
								</div>
								<div style={{ color: '#888', fontSize: '0.65rem', fontFamily: 'monospace' }}>
									<span style={{ color: '#0f5', fontWeight: 'bold', fontSize: '0.85rem' }}>{miningStatus.total_mining_power.toFixed(4)}</span> TON / Hour
									<span style={{ color: '#555' }}> · </span>{miningStatus.device_count} 台设备
								</div>
							</div>
						</div>

						{earnings.length > 0 && (
							<div style={{ background: '#111', borderRadius: '12px', padding: '16px', marginBottom: '16px', border: '1px solid #1a1a1a' }}>
								<div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
									<span style={{ color: '#666', fontSize: '0.65rem', fontWeight: 'bold', letterSpacing: '1px' }}>💰 最近收益</span>
									<button onClick={fetchEarnings} style={{ background: 'transparent', border: 'none', color: '#4a9eff', fontSize: '0.6rem', cursor: 'pointer', fontFamily: 'monospace' }}>🔄</button>
								</div>
								<div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '140px', overflowY: 'auto' }}>
									{earnings.map((rec, i) => (
										<div key={rec.id} style={{
											background: '#0a0a0a', borderRadius: '6px', padding: '8px 10px',
											display: 'flex', justifyContent: 'space-between', alignItems: 'center',
											animation: `floatUp 0.3s ease-out ${i * 0.05}s both`,
											border: '1px solid #1a1a1a'
										}}>
											<span style={{ color: '#0f5', fontSize: '0.75rem', fontWeight: 'bold', fontFamily: 'monospace' }}>
												+{rec.amount.toFixed(4)} TON
											</span>
											<span style={{ color: '#444', fontSize: '0.55rem', fontFamily: 'monospace' }}>
												{(() => {
													try { const d = new Date(rec.created_at); return `${d.getMonth()+1}/${d.getDate()} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`; } catch { return rec.created_at; }
												})()}
											</span>
										</div>
									))}
								</div>
							</div>
						)}
					</>
				);
			})()}

			<div style={{ display: 'flex', gap: '8px', marginBottom: '16px' }}>
				<input value={name} onChange={e => setName(e.target.value)} placeholder="节点名称..." style={{ flex: 1, background: '#111', color: '#0f5', border: '1px solid #333', padding: '12px', fontSize: '0.85rem', borderRadius: '8px' }} />
				<button onClick={handleActivate} style={{ background: '#0f5', color: '#000', border: 'none', padding: '12px 16px', cursor: 'pointer', fontWeight: 'bold', fontSize: '0.85rem', borderRadius: '8px' }}>+ ACTIVATE</button>
			</div>

			{!isPro && !isLocalhost && (
				<UpgradePro
					tgId={user.id}
					tonConnectUI={tonConnectUI}
					onUpgradeSuccess={() => { setIsPro(true); refresh(); }}
				/>
			)}

			{isPro && (
				<div style={{ background: 'linear-gradient(135deg, rgba(255,215,0,0.1), rgba(255,140,0,0.05))', borderRadius: '12px', padding: '16px', marginBottom: '16px', border: '1px solid #ffd700', textAlign: 'center', boxShadow: '0 0 30px rgba(255,215,0,0.3)' }}>
					<span style={{ fontSize: '2rem' }}>👑</span>
					<h3 style={{ margin: '8px 0 4px 0', color: '#ffd700', fontSize: '1.1rem', fontWeight: 'bold', textShadow: '0 0 20px rgba(255,215,0,0.5)' }}>PRO USER</h3>
					<p style={{ margin: 0, color: '#ff8c00', fontSize: '0.8rem', fontWeight: 'bold' }}>所有设备算力已提升 50%</p>
				</div>
			)}

			<CommissionPanel />

			<div style={{ display: 'flex', gap: '6px', marginBottom: '16px' }}>
				{(['devices', 'leaderboard', 'tasks'] as const).map(tab => {
					const labels: Record<string, string> = { devices: '📡 我的设备', leaderboard: '🏆 战力排行', tasks: '🎯 任务' };
					return (
						<button key={tab} onClick={() => setActiveTab(tab)} style={{
							flex: 1, background: activeTab === tab ? '#0f5' : '#111',
							color: activeTab === tab ? '#000' : '#666',
							border: `1px solid ${activeTab === tab ? '#0f5' : '#333'}`,
							padding: '10px', cursor: 'pointer', fontSize: '0.8rem',
							fontWeight: 'bold', borderRadius: '8px', fontFamily: 'monospace'
						}}>{labels[tab]}</button>
					);
				})}
			</div>

			{activeTab === 'leaderboard' && (
				<div style={{ marginBottom: '16px' }}>
					<div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
						<span style={{ color: '#666', fontSize: '0.7rem' }}>TOP 50 PLAYERS BY HASHPower</span>
						{!isLocalhost && (
							<button onClick={fetchLeaderboard} disabled={leaderboardLoading} style={{ background: 'transparent', color: leaderboardLoading ? '#333' : '#0f5', border: '1px solid #333', padding: '4px 10px', cursor: leaderboardLoading ? 'not-allowed' : 'pointer', fontSize: '0.65rem', borderRadius: '4px', fontFamily: 'monospace' }}>
								{leaderboardLoading ? '⏳' : '↻ REFRESH'}
							</button>
						)}
					</div>
					<div style={{ background: '#111', borderRadius: '10px', padding: '12px', minHeight: '200px' }}>
						{isLocalhost ? (
							<div style={{ textAlign: 'center', padding: '40px 20px', color: '#444', fontSize: '0.8rem' }}>
								<div style={{ fontSize: '2rem', marginBottom: '10px' }}>🏆</div><div>本地模式不支持排行榜</div>
							</div>
						) : leaderboardLoading ? (
							<div style={{ textAlign: 'center', padding: '40px 20px', color: '#444', fontSize: '0.8rem' }}>
								<div style={{ fontSize: '1.5rem', marginBottom: '10px', animation: 'pulse 1s infinite' }}>⏳</div><div>正在加载排行榜...</div>
							</div>
						) : leaderboard.length === 0 ? (
							<div style={{ textAlign: 'center', padding: '40px 20px', color: '#444', fontSize: '0.8rem' }}>
								<div style={{ fontSize: '2rem', marginBottom: '10px' }}>📊</div><div>暂无排行数据</div>
							</div>
						) : (
							<>
								{leaderboard.map((entry: any) => (
									<div key={entry.user_id} style={{ background: getRankBg(entry.rank), borderRadius: '8px', padding: '12px', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '10px', border: `1px solid ${entry.rank <= 3 ? getRankColor(entry.rank) : '#222'}` }}>
										<span style={{ fontSize: '1.2rem', flexShrink: 0, color: getRankColor(entry.rank), fontWeight: 'bold', width: '40px', textAlign: 'center' }}>{getTrophyIcon(entry.rank)}</span>
										<div style={{ flex: 1, minWidth: 0 }}>
											<div style={{ fontSize: '0.8rem', color: '#0f5', fontWeight: 'bold', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{entry.display_name}</div>
											<div style={{ fontSize: '0.65rem', color: '#666' }}>{entry.device_count} 台设备</div>
										</div>
										<div style={{ textAlign: 'right', flexShrink: 0 }}>
											<div style={{ fontSize: '0.75rem', color: getRankColor(entry.rank), fontWeight: 'bold' }}>{entry.total_hashrate.toFixed(1)}</div>
											<div style={{ fontSize: '0.6rem', color: '#666' }}>HASHRATE</div>
										</div>
									</div>
								))}
							</>
						)}
					</div>
					{myRank !== null && myRank > 20 && (
						<div style={{ background: '#1a1a1a', borderRadius: '8px', padding: '12px', marginTop: '8px', textAlign: 'center', border: '1px solid #333' }}>
							<span style={{ color: '#666', fontSize: '0.75rem' }}>Your Rank: </span>
							<span style={{ color: '#0f5', fontSize: '0.9rem', fontWeight: 'bold' }}>#{myRank}</span>
						</div>
					)}
					{myRank !== null && myRank <= 20 && (
						<div style={{ background: 'linear-gradient(135deg, rgba(0,255,68,0.1), rgba(0,255,68,0.05))', borderRadius: '8px', padding: '12px', marginTop: '8px', textAlign: 'center', border: '1px solid #0f5' }}>
							<span style={{ color: '#0f5', fontSize: '0.85rem', fontWeight: 'bold' }}>🎯 你当前排名: #{myRank}</span>
						</div>
					)}
				</div>
			)}

			{activeTab === 'tasks' && (
				<div style={{ marginBottom: '16px' }}>
					<div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
						<span style={{ color: '#666', fontSize: '0.7rem' }}>AIRDROP TASKS</span>
					</div>
					<div style={{ background: '#111', borderRadius: '10px', padding: '12px', minHeight: '200px' }}>
						{isLocalhost ? (
							<div style={{ textAlign: 'center', padding: '40px 20px', color: '#444', fontSize: '0.8rem' }}>
								<div style={{ fontSize: '2rem', marginBottom: '10px' }}>🎯</div><div>本地模式不支持任务</div>
							</div>
						) : tasksLoading ? (
							<div style={{ textAlign: 'center', padding: '40px 20px', color: '#444', fontSize: '0.8rem' }}>
								<div style={{ fontSize: '1.5rem', marginBottom: '10px', animation: 'pulse 1s infinite' }}>⏳</div><div>正在加载任务...</div>
							</div>
						) : tasks.length === 0 ? (
							<div style={{ textAlign: 'center', padding: '40px 20px', color: '#444', fontSize: '0.8rem' }}>
								<div style={{ fontSize: '2rem', marginBottom: '10px' }}>📋</div><div>暂无任务</div>
							</div>
						) : (
							tasks.map((task: any) => (
								<div key={task.id} style={{ background: task.is_completed ? '#0a0a0a' : '#1a1a1a', borderRadius: '8px', padding: '14px', marginBottom: '8px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', opacity: task.is_completed ? 0.6 : 1 }}>
									<div style={{ flex: 1, minWidth: 0 }}>
										<div style={{ fontSize: '0.8rem', color: task.is_completed ? '#666' : '#0f5', fontWeight: 'bold' }}>{task.title}</div>
										<div style={{ fontSize: '0.65rem', color: '#888', marginTop: '2px' }}>{task.description}</div>
										<div style={{ fontSize: '0.65rem', color: '#ffd700', marginTop: '4px' }}>💎 +{task.reward_hashrate} Hashrate</div>
									</div>
									{task.is_completed ? (
										<div style={{ background: '#333', color: '#888', border: 'none', padding: '8px 16px', fontSize: '0.7rem', fontWeight: 'bold', borderRadius: '6px', cursor: 'default', fontFamily: 'monospace' }}>Done</div>
									) : (
										<button
											onClick={() => verifyingTasks.has(task.id) ? handleTaskVerify(task) : handleTaskStart(task)}
											disabled={taskProcessing.has(task.id)}
											style={{
												background: taskProcessing.has(task.id) ? '#666' : (verifyingTasks.has(task.id) ? 'linear-gradient(135deg, #ff8c00, #ffd700)' : 'linear-gradient(135deg, #0f5, #0c5)'),
												color: '#000', border: 'none', padding: '8px 16px',
												cursor: taskProcessing.has(task.id) ? 'not-allowed' : 'pointer',
												fontSize: '0.7rem', fontWeight: 'bold', borderRadius: '6px', fontFamily: 'monospace'
											}}
										>
											{taskProcessing.has(task.id) ? '⏳' : (verifyingTasks.has(task.id) ? 'Verify' : 'Go')}
										</button>
									)}
								</div>
							))
						)}
					</div>
				</div>
			)}

			{activeTab === 'devices' && (
				<>
					<div style={{ background: '#111', borderRadius: '10px', padding: '12px', marginBottom: '16px' }}>
						<div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
							<div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
								<span></span>
								<span style={{ fontSize: '0.85rem', color: '#0f5', fontWeight: 'bold' }}>MY TEAM</span>
							</div>
							{isLocalhost && (
								<button onClick={handleSimulateApprenticeClaim} style={{ background: 'transparent', color: '#ffd700', border: '1px solid #ffd700', padding: '4px 8px', cursor: 'pointer', fontSize: '0.65rem', fontWeight: 'bold', borderRadius: '4px' }}>+ SIMULATE</button>
							)}
						</div>
						<div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
							<div style={{ background: '#0a0a0a', borderRadius: '8px', padding: '12px', textAlign: 'center' }}>
								<p style={{ color: '#666', margin: '0 0 4px 0', fontSize: '0.65rem' }}>INVITEES</p>
								<p style={{ color: '#0f5', margin: 0, fontSize: '1.2rem', fontWeight: 'bold' }}>{teamStats.invitee_count}</p>
							</div>
							<div style={{ background: '#0a0a0a', borderRadius: '8px', padding: '12px', textAlign: 'center' }}>
								<p style={{ color: '#666', margin: '0 0 4px 0', fontSize: '0.65rem' }}>TOTAL CONTRIBUTED</p>
								<p style={{ color: '#ffd700', margin: 0, fontSize: '1.2rem', fontWeight: 'bold' }}>{Number(teamStats.total_contributed).toFixed(6)}</p>
							</div>
						</div>
					</div>

					<div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
						{devices.length === 0 ? (
							<div style={{ textAlign: 'center', padding: '40px 20px', color: '#444', fontSize: '0.8rem' }}>
								<div style={{ fontSize: '2rem', marginBottom: '10px' }}>📡</div><div>暂无设备</div>
								<div style={{ color: '#333', marginTop: '4px' }}>点击上方 ACTIVATE 添加节点</div>
							</div>
						) : (
							devices.map((d: any) => (
								<div key={d.id} style={{ background: '#111', borderRadius: '10px', padding: '14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
									<div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: 0 }}>
										<span style={{ color: d.tier === 'Pro' ? '#ffd700' : d.tier === 'Bonus' ? '#0cf' : '#555', fontSize: '0.65rem', fontWeight: 'bold', flexShrink: 0 }}>[{d.tier || 'Basic'}]</span>
										<span style={{ fontSize: '0.8rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.device_name}</span>
									</div>
									<div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
										<span style={{ fontSize: '0.75rem', color: '#0f5' }}>{Number(d.earnings).toFixed(4)}</span>
										{(!d.tier || d.tier === 'Basic') && (
											<button onClick={() => handleUpgrade(d.id)} disabled={upgradingId === d.id} style={{ background: upgradingId === d.id ? '#666' : 'linear-gradient(135deg, #ffd700, #ff8c00)', color: '#000', border: 'none', padding: '8px 12px', cursor: upgradingId === d.id ? 'not-allowed' : 'pointer', fontSize: '0.7rem', fontWeight: 'bold', borderRadius: '6px', opacity: upgradingId === d.id ? 0.6 : 1 }}>
												{upgradingId === d.id ? '⏳ 升级中...' : 'UP PRO'}
											</button>
										)}
									</div>
								</div>
							))
						)}
					</div>
				</>
			)}

			<WithdrawModal
				show={showWithdrawModal}
				onClose={() => setShowWithdrawModal(false)}
				balance={totalDisplay}
				onSuccess={refresh}
				currentUserId={user.id}
			/>

			<div style={{ textAlign: 'center', marginTop: '30px', color: '#333', fontSize: '0.65rem' }}>
				{isLocalhost ? '️ LOCAL DEBUG MODE' : '🚀 PRODUCTION MODE'}
			</div>
		</div>
	);
}

export default function Home() {
	const [mounted, setMounted] = useState(false);

	useEffect(() => {
		if (typeof window === 'undefined') { setMounted(true); return; }
		try {
			const tg = (window as any).Telegram?.WebApp;
			const initData = tg?.initData;
			if (initData) {
				const params = new URLSearchParams(initData);
				const userStr = params.get('user');
				if (userStr) {
					const tgUser = JSON.parse(userStr);
					const currentUserId = String(tgUser.id);
					const lastTgUserId = localStorage.getItem('last_tg_user_id');
					if (lastTgUserId && lastTgUserId !== currentUserId) {
						console.warn(`[Isolation] User switched: was ${lastTgUserId}, now ${currentUserId}. Wiping TonConnect storage...`);
						const toDelete: string[] = [];
						for (let i = 0; i < localStorage.length; i++) {
							const key = localStorage.key(i);
							if (key?.includes('ton-connect') || key?.includes('tonconnect') || key?.includes('TON_CONNECT')) {
								toDelete.push(key);
							}
						}
						toDelete.forEach(k => {
							try { localStorage.removeItem(k); console.log(`[Isolation] Deleted: ${k}`); } catch {}
						});
					}
					localStorage.setItem('last_tg_user_id', currentUserId);
				}
			}
		} catch (e) { console.warn('[Isolation] Early init error:', e); }
		setMounted(true);
	}, []);

	if (!mounted) return (
		<div style={{ background: '#0a0a0a', color: '#0f5', height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'monospace' }}>
			<div style={{ textAlign: 'center' }}>
				<div style={{ fontSize: '2rem', marginBottom: '10px' }}>⚠️</div>
				<div style={{ fontSize: '0.8rem', animation: 'pulse 1s infinite' }}>正在穿透隧道加载...</div>
				<style>{`@keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.5; } }`}</style>
			</div>
		</div>
	);
	return (
		<TonConnectUIProvider manifestUrl="https://depin-hub.pages.dev/tonconnect-manifest.json">
			<Dashboard />
		</TonConnectUIProvider>
	);
}
