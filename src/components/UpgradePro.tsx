'use client';
import { useState } from 'react';
import { beginCell, Address } from '@ton/core';

interface UpgradeProProps {
	tgId: string;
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

export default function UpgradePro({ tgId, tonConnectUI, onUpgradeSuccess }: UpgradeProProps) {
	const [isUpgrading, setIsUpgrading] = useState(false);
	const [status, setStatus] = useState<'idle' | 'pending' | 'verifying' | 'success' | 'error'>('idle');
	const [statusMessage, setStatusMessage] = useState('');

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
			const comment = `DEPIN_PRO_${tgId}`;
			const payloadBoc = buildCommentCell(comment);

			// 🚀 把之前那行 const rawAddress = Address.parse(...).toRawString(); 彻底删掉！

			const result = await tonConnectUI.sendTransaction({
				validUntil: Math.floor(Date.now() / 1000) + 360,
				network: "-239",
				messages: [
					{
						// 🚀 直接把你刚刚新鲜复制的地址贴在双引号里！不要任何包装！
						address: "UQBx91a8jX2MHNxVGrtVAI0NCCt9X3F42dihso8P4FcxnDCM",
						amount: "10000000",
						payload: payloadBoc
					}
				]
			});

			setStatus('verifying');
			setStatusMessage('支付已上链，正在等待区块确认 (约需15秒)...');

			await new Promise(resolve => setTimeout(resolve, 15000));

			const verifyRes = await fetch('/api/upgrade', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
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
					<p style={{ margin: '2px 0 0 0', color: '#888', fontSize: '0.75rem' }}>0.01 TON - 算力提升 50%</p>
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
				{isUpgrading ? '⏳ 处理中...' : status === 'success' ? '✅ 已升级' : '👑 支付 0.01 TON 升级 PRO'}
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