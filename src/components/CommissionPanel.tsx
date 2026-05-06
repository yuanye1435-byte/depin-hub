'use client';
import { useEffect, useState } from 'react';

interface CommissionStats {
	balance: number;
	pro_referrals: number;
	total_commissions: number;
	total_referral: number;
	membership: {
		displayName: string;
		capabilities: {
			referralDepth: number;
		};
	};
	eligible_referral_levels: number;
	second_level_referral_enabled: boolean;
}

export default function CommissionPanel() {
	const [stats, setStats] = useState<CommissionStats | null>(null);
	const [loading, setLoading] = useState(true);

	const fetchStats = async () => {
		setLoading(true);
		try {
			const tg = (window as any).Telegram?.WebApp;
			const initData = tg?.initData || tg?.initDataUnsafe?.query_id || '';
			const headers: Record<string, string> = {
				'Content-Type': 'application/json',
				'X-Telegram-Init-Data': initData,
			};

			const res = await fetch(`/api/user-stats?t=${Date.now()}`, { headers, cache: 'no-store' });
			if (res.ok) {
				const data = await res.json();
				setStats({
					balance: data.commission_balance || 0,
					pro_referrals: data.pro_referrals || 0,
					total_commissions: data.total_commissions || 0,
					total_referral: data.total_commission_amount || 0,
					membership: data.membership,
					eligible_referral_levels: data.eligible_referral_levels || 1,
					second_level_referral_enabled: !!data.second_level_referral_enabled,
				});
			}
		} catch (e) {
			console.error('获取佣金数据失败:', e);
		} finally {
			setLoading(false);
		}
	};

	useEffect(() => { fetchStats(); }, []);

	if (loading) {
		return (
			<div style={{ background: 'linear-gradient(135deg, #1a1a2e, #16213e)', borderRadius: '12px', padding: '16px', marginBottom: '16px', border: '1px solid #333' }}>
				<div style={{ textAlign: 'center', color: '#444', fontSize: '0.8rem' }}>
					<span style={{ fontSize: '1.5rem' }}>⏳</span>
					<div style={{ marginTop: '4px' }}>加载佣金数据...</div>
				</div>
			</div>
		);
	}

	if (!stats) {
		return null;
	}

	return (
		<div style={{ background: 'linear-gradient(135deg, #1a1a2e, #16213e)', borderRadius: '12px', padding: '16px', marginBottom: '16px', border: '1px solid #0cf', boxShadow: '0 0 20px rgba(0,204,255,0.15)' }}>
			<div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
				<div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
					<span style={{ fontSize: '1.3rem' }}>💰</span>
					<span style={{ fontSize: '0.85rem', color: '#0cf', fontWeight: 'bold' }}>多级分红中心</span>
				</div>
				<button onClick={fetchStats} style={{ background: 'transparent', color: '#0cf', border: '1px solid #333', padding: '4px 10px', cursor: 'pointer', fontSize: '0.65rem', borderRadius: '4px' }}>↻ 刷新</button>
			</div>

			<div style={{ background: '#0a0a0a', borderRadius: '10px', padding: '16px', marginBottom: '12px', textAlign: 'center', border: '1px solid #0cf' }}>
				<p style={{ color: '#666', margin: '0 0 4px 0', fontSize: '0.65rem' }}>累计分红收益</p>
				<p style={{ color: '#0cf', margin: 0, fontSize: '1.8rem', fontWeight: 'bold', textShadow: '0 0 20px rgba(0,204,255,0.5)' }}>{stats.total_referral.toFixed(4)}</p>
				<p style={{ color: '#888', margin: '4px 0 0 0', fontSize: '0.65rem' }}>TON</p>
			</div>

			<div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '12px' }}>
				<div style={{ background: '#0a0a0a', borderRadius: '8px', padding: '12px', textAlign: 'center' }}>
					<p style={{ color: '#666', margin: '0 0 4px 0', fontSize: '0.6rem' }}>PRO 徒弟</p>
					<p style={{ color: '#ffd700', margin: 0, fontSize: '1.2rem', fontWeight: 'bold' }}>{stats.pro_referrals}</p>
				</div>
				<div style={{ background: '#0a0a0a', borderRadius: '8px', padding: '12px', textAlign: 'center' }}>
					<p style={{ color: '#666', margin: '0 0 4px 0', fontSize: '0.6rem' }}>分佣总额</p>
					<p style={{ color: '#0f5', margin: 0, fontSize: '1.2rem', fontWeight: 'bold' }}>{stats.balance.toFixed(3)}</p>
				</div>
			</div>

			<div style={{ marginTop: '12px', padding: '10px', background: 'rgba(0,204,255,0.05)', borderRadius: '8px', border: '1px solid rgba(0,204,255,0.2)' }}>
				<p style={{ color: '#888', margin: 0, fontSize: '0.6rem', lineHeight: '1.6' }}>
					📊 当前等级：{stats.membership?.displayName || 'Free'} · 可用邀请层级 {stats.eligible_referral_levels} 级<br/>
					一级分佣：徒弟开通 PRO → 你获得 0.002 TON<br/>
					{stats.second_level_referral_enabled
						? '二级分佣：徒弟的徒弟开通 PRO → 你获得 0.0005 TON'
						: '二级分佣：升级 PRO 后解锁'}
				</p>
			</div>
		</div>
	);
}
