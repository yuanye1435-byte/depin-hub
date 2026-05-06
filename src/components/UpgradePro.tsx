'use client';
import { useState } from 'react';
import { beginCell } from '@ton/core';
import {
	buildMembershipUpgradeComment,
	DEFAULT_TON_RECEIVER_WALLET,
	UPGRADE_PAYMENT_AMOUNT_NANO,
} from '../../shared/ton-payments';

interface UpgradeProProps {
	tgId: string;
	membership: {
		upgradePriceTon: number;
		benefits: string[];
		capabilities: {
			dailyTaskLimit: number;
			rewardMultiplier: number;
			claimCadenceHours: number;
			referralDepth: number;
		};
	};
	tonConnectUI: any;
	onUpgradeSuccess: () => void;
}

function buildCommentCell(text: string): string {
	const body = beginCell()
		.storeUint(0, 32)
		.storeStringTail(text)
		.endCell();
	return body.toBoc().toString('base64');
}

export default function UpgradePro({ tgId, membership, tonConnectUI, onUpgradeSuccess }: UpgradeProProps) {
	const [isUpgrading, setIsUpgrading] = useState(false);
	const [status, setStatus] = useState<'idle' | 'pending' | 'verifying' | 'success' | 'error'>('idle');
	const [statusMessage, setStatusMessage] = useState('');
	const priceText = membership.upgradePriceTon.toFixed(2);

	const getTelegramHeaders = (): Record<string, string> => {
		const tg = (window as any).Telegram?.WebApp;
		const initData = tg?.initData ?? '';
		return initData ? { 'X-Telegram-Init-Data': initData } : {};
	};

	const handleUpgrade = async () => {
		if (isUpgrading) return;
		if (!tonConnectUI?.wallet) {
			alert('请先连接 TON 钱包');
			return;
		}

		setIsUpgrading(true);
		setStatus('pending');
		setStatusMessage('正在发起支付...');

		try {
			const comment = buildMembershipUpgradeComment(tgId);
			const payloadBoc = buildCommentCell(comment);

			const result = await tonConnectUI.sendTransaction({
				validUntil: Math.floor(Date.now() / 1000) + 360,
				network: "-239",
				messages: [
					{
						address: DEFAULT_TON_RECEIVER_WALLET,
						amount: UPGRADE_PAYMENT_AMOUNT_NANO,
						payload: payloadBoc
					}
				]
			});

			setStatus('verifying');
			setStatusMessage('支付已上链，正在等待区块确认 (约需15秒)...');

			await new Promise(resolve => setTimeout(resolve, 15000));

			const verifyRes = await fetch('/api/upgrade', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', ...getTelegramHeaders() },
				body: JSON.stringify({
					tg_id: tgId,
					transaction_boc: result.boc,
					amount: "10000000"
				})
			});

			const verifyData = await verifyRes.json();

			if (verifyData.success) {
				setStatus('success');
				setStatusMessage('升级成功！');
				setTimeout(() => {
					onUpgradeSuccess();
				}, 1500);
			} else {
				setStatus('error');
				setStatusMessage(`验证失败: ${verifyData.error || '未知错误'}`);
			}
		} catch (err: any) {
			setStatus('error');
			setStatusMessage(err.message || '支付失败，请重试');
		} finally {
			setIsUpgrading(false);
		}
	};

	const getStatusIcon = () => {
		switch (status) {
			case 'pending': return '⏳';
			case 'verifying': return '🔍';
			case 'success': return '✅';
			case 'error': return '❌';
			default: return '👑';
		}
	};

	const getStatusColor = () => {
		switch (status) {
			case 'verifying': return '#ffd700';
			case 'success': return '#0f5';
			case 'error': return '#ff4444';
			default: return '#000';
		}
	};

	return (
		<div style={{ background: '#111', borderRadius: '12px', padding: '16px', marginBottom: '16px', border: '1px solid #ffd700', boxShadow: '0 0 20px rgba(255,215,0,0.2)' }}>
			<div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
				<span style={{ fontSize: '1.5rem' }}>👑</span>
				<div>
					<h3 style={{ margin: 0, color: '#ffd700', fontSize: '1rem', fontWeight: 'bold' }}>Upgrade to PRO</h3>
					<p style={{ margin: '2px 0 0 0', color: '#888', fontSize: '0.75rem' }}>{priceText} TON - 更高任务额度与奖励倍率</p>
				</div>
			</div>

			<div style={{ background: '#0a0a0a', borderRadius: '8px', padding: '10px 12px', marginBottom: '12px', border: '1px solid #222' }}>
				<div style={{ color: '#ffd700', fontSize: '0.7rem', fontWeight: 'bold', marginBottom: '6px' }}>PRO 权益</div>
				<div style={{ color: '#888', fontSize: '0.7rem', lineHeight: '1.6' }}>
					任务上限 {membership.capabilities.dailyTaskLimit} / 天 · 奖励倍率 {membership.capabilities.rewardMultiplier}x · 提现节奏 {membership.capabilities.claimCadenceHours} 小时 · 邀请层级 {membership.capabilities.referralDepth} 级
				</div>
				<div style={{ color: '#666', fontSize: '0.65rem', marginTop: '6px', lineHeight: '1.5' }}>
					{membership.benefits.join(' / ')}
				</div>
			</div>

			{status !== 'idle' && (
				<div style={{ background: '#1a1a1a', borderRadius: '8px', padding: '12px', marginBottom: '12px', textAlign: 'center', border: `1px solid ${getStatusColor()}` }}>
					<span style={{ fontSize: '1.2rem' }}>{getStatusIcon()}</span>
					<span style={{ color: getStatusColor(), fontSize: '0.85rem', marginLeft: '8px' }}>{statusMessage}</span>
				</div>
			)}

			<button
				onClick={handleUpgrade}
				disabled={isUpgrading || status === 'success'}
				style={{
					width: '100%',
					background: isUpgrading || status === 'success'
						? '#333'
						: 'linear-gradient(135deg, #ffd700, #ff8c00)',
					color: isUpgrading || status === 'success' ? '#666' : '#000',
					border: 'none',
					padding: '14px',
					cursor: isUpgrading || status === 'success' ? 'not-allowed' : 'pointer',
					fontWeight: 'bold',
					fontSize: '0.9rem',
					borderRadius: '8px',
					fontFamily: 'monospace',
					transition: 'all 0.3s ease'
				}}
			>
				{isUpgrading ? '⏳ 处理中...' : status === 'success' ? '✅ 已升级' : `👑 支付 ${priceText} TON 升级 PRO`}
			</button>

			{status === 'error' && (
				<button
					onClick={() => { setStatus('idle'); setStatusMessage(''); }}
					style={{
						width: '100%',
						background: 'transparent',
						color: '#0f5',
						border: '1px solid #333',
						padding: '10px',
						cursor: 'pointer',
						fontSize: '0.8rem',
						borderRadius: '8px',
						fontFamily: 'monospace',
						marginTop: '8px'
					}}
				>
					重试
				</button>
			)}
		</div>
	);
}
