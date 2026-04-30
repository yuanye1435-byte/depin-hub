'use client';
import { useState, useEffect } from 'react';
import {
  useTonAddress,
  TonConnectButton,
} from '@tonconnect/ui-react';

const FEE = 0.02;
const MIN_WITHDRAW = 0.1;

function getCurrentUserId(): string | null {
  const tg = (window as any).Telegram?.WebApp;
  if (tg?.initDataUnsafe?.user?.id) return String(tg.initDataUnsafe.user.id);
  return null;
}

function maskAddress(addr: string): string {
  if (addr.length <= 9) return addr;
  return `${addr.slice(0, 4)}...${addr.slice(-5)}`;
}

function clearUserCache() {
  if (typeof window === 'undefined') return;
  const keysToRemove = ['depin_user', 'depin_mock_devices', 'depin_withdraw_wallet'];
  keysToRemove.forEach(k => { try { localStorage.removeItem(k); } catch {} });
  const toDelete: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    try {
      const key = localStorage.key(i);
      if (key?.startsWith('depin_user_') || key?.startsWith('depin_wallet_')) toDelete.push(key);
    } catch {}
  }
  toDelete.forEach(k => { try { localStorage.removeItem(k); } catch {} });
}

function formatDate(isoStr: string): string {
  if (!isoStr) return '';
  try {
    const d = new Date(isoStr);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return isoStr;
  }
}

function getStatusColor(status: string): string {
  const map: Record<string, string> = {
    processing: '#ff8c00',
    pending: '#ffd700',
    completed: '#0f5',
    failed: '#ff4444',
    refunded: '#888',
  };
  return map[status] || '#888';
}

function getStatusLabel(status: string): string {
  const map: Record<string, string> = {
    processing: '处理中',
    pending: '等待中',
    completed: '已完成',
    failed: '失败',
    refunded: '已退款',
  };
  return map[status] || status;
}

interface WithdrawRecord {
  id: number;
  amount: number;
  actual_amount: number;
  wallet_address: string;
  status: string;
  fee: number;
  created_at: string;
}

interface WithdrawModalProps {
  show: boolean;
  onClose: () => void;
  balance: number;
  onSuccess: () => void;
  currentUserId: string;
}

export default function WithdrawModal({
  show,
  onClose,
  balance,
  onSuccess,
  currentUserId
}: WithdrawModalProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const userAddress = useTonAddress();
  const [boundWallet, setBoundWallet] = useState('');
  const [isBinding, setIsBinding] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [lastUserId, setLastUserId] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [inputAmount, setInputAmount] = useState('');
  const [history, setHistory] = useState<WithdrawRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const walletConnected = !!userAddress;
  const walletMismatch = walletConnected && boundWallet && userAddress !== boundWallet;
  const walletMatched = walletConnected && boundWallet && userAddress === boundWallet;

  const maxWithdraw = Math.max(0, balance - FEE);
  const inputNum = parseFloat(inputAmount) || 0;
  const isAmountValid = inputNum > 0 && inputNum <= maxWithdraw && inputNum >= MIN_WITHDRAW;
  const isDisabled = isSubmitting || !walletMatched || !isAmountValid;

  const getHeaders = () => {
    const tg = (window as any).Telegram?.WebApp;
    const initData = tg?.initData || tg?.initDataUnsafe?.query_id || '';
    return {
      'Content-Type': 'application/json',
      'X-Telegram-Init-Data': initData,
      'X-Debug-Key': 'depin_dev_2026_secret_key',
    };
  };

  const fetchBoundWallet = async () => {
    setFetching(true);
    try {
      const res = await fetch('/api/wallet-info', { headers: getHeaders(), cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setBoundWallet(data.wallet_address || '');
      } else {
        setBoundWallet('');
      }
    } catch (e) {
      console.error('获取绑定钱包失败:', e);
      setBoundWallet('');
    } finally {
      setFetching(false);
    }
  };

  const fetchHistory = async () => {
    setHistoryLoading(true);
    try {
      const res = await fetch('/api/withdraw-history', { headers: getHeaders(), cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setHistory(Array.isArray(data) ? data : []);
      } else {
        setHistory([]);
      }
    } catch (e) {
      console.error('获取提现历史失败:', e);
      setHistory([]);
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    if (!show) return;
    setConfirmed(false);
    setInputAmount('');
    const tgUserId = getCurrentUserId();
    const cachedUser = (() => {
      try {
        const c = localStorage.getItem('depin_user');
        return c ? JSON.parse(c) : null;
      } catch { return null; }
    })();

    if (cachedUser && cachedUser.id && tgUserId && cachedUser.id !== tgUserId) {
      console.warn(`[Auth] User switched: cache=${cachedUser.id} current=${tgUserId}, clearing cache`);
      clearUserCache();
    }

    if (lastUserId !== currentUserId) {
      console.log(`[Wallet] Refreshing wallet for user: ${currentUserId}`);
      setBoundWallet('');
      fetchBoundWallet();
      fetchHistory();
      setLastUserId(currentUserId);
    }
  }, [show, currentUserId]);

  useEffect(() => {
    if (show && walletMatched) {
      fetchHistory();
    }
  }, [show, walletMatched]);

  const handleMax = () => {
    setInputAmount(maxWithdraw > 0 ? maxWithdraw.toFixed(4) : '0');
  };

  const handleBindWallet = async () => {
    if (!userAddress) { alert('请先连接 TON 钱包'); return; }
    setIsBinding(true);
    try {
      const res = await fetch('/api/bind-wallet', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ wallet_address: userAddress })
      });
      const data = await res.json();
      if (data.success) {
        setBoundWallet(userAddress);
        alert('✅ 钱包地址绑定成功');
      } else {
        alert(`❌ ${data.error}`);
      }
    } catch (e: any) {
      alert(`❌ ${e?.message || String(e)}`);
    } finally {
      setIsBinding(false);
    }
  };

  const handleSubmit = async () => {
    if (!isAmountValid) {
      alert(`请输入有效金额（${MIN_WITHDRAW} ~ ${maxWithdraw.toFixed(4)} TON）`);
      return;
    }
    setConfirmed(true);
  };

  const handleConfirmSend = async () => {
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/withdraw', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ wallet_address: userAddress, amount: inputNum })
      });
      const data = await res.json();
      if (data.success) {
        alert(`✅ ${data.message}`);
        onClose();
        onSuccess();
      } else {
        alert(`❌ ${data.error}`);
      }
    } catch (e: any) {
      alert(`❌ ${e?.message || String(e)}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!show) return null;

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
        background: 'rgba(0,0,0,0.85)', display: 'flex', alignItems: 'center',
        justifyContent: 'center', zIndex: 9999, padding: '20px',
        backdropFilter: 'blur(4px)'
      }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          background: '#0d0d0d', borderRadius: '20px', padding: '28px',
          width: '100%', maxWidth: '420px', border: '1px solid #1a1a1a',
          boxShadow: '0 0 40px rgba(0,255,85,0.08)', maxHeight: '90vh', overflowY: 'auto'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontSize: '1.3rem' }}>💸</span>
            <h3 style={{ margin: 0, color: '#0f5', fontSize: '1.05rem', fontWeight: 'bold', letterSpacing: '1px' }}>WITHDRAW</h3>
          </div>
          <button
            onClick={onClose}
            style={{ background: 'transparent', color: '#555', border: 'none', fontSize: '1.6rem', cursor: 'pointer', lineHeight: 1, padding: 0 }}
          >
            ×
          </button>
        </div>

        <div style={{ background: '#0a0a0a', borderRadius: '12px', padding: '18px', marginBottom: '20px', textAlign: 'center', border: '1px solid #1a1a1a' }}>
          <p style={{ color: '#555', margin: '0 0 6px 0', fontSize: '0.65rem', textTransform: 'uppercase', letterSpacing: '1px' }}>Available Balance</p>
          <p style={{ color: '#0f5', margin: 0, fontSize: '1.6rem', fontWeight: 'bold', fontFamily: 'monospace' }}>{balance.toFixed(4)}</p>
          <p style={{ color: '#333', margin: '4px 0 0 0', fontSize: '0.6rem' }}>DEPIN</p>
        </div>

        <div style={{ marginBottom: '16px' }}>
          <label style={{ color: '#555', fontSize: '0.65rem', marginBottom: '8px', display: 'block', textTransform: 'uppercase', letterSpacing: '1px' }}>
            提现金额 (TON)
          </label>
          <div style={{ display: 'flex', gap: '10px' }}>
            <input
              type="number"
              step="0.0001"
              min="0"
              placeholder="0.0000"
              value={inputAmount}
              onChange={e => setInputAmount(e.target.value)}
              style={{
                flex: 1,
                background: '#0a0a0a',
                border: '1px solid #2a2a2a',
                borderRadius: '10px',
                padding: '12px 14px',
                color: '#0f5',
                fontSize: '1rem',
                fontFamily: 'monospace',
                outline: 'none',
              }}
            />
            <button
              onClick={handleMax}
              disabled={maxWithdraw <= 0}
              style={{
                background: maxWithdraw <= 0 ? '#1a1a1a' : 'linear-gradient(135deg, #4a9eff, #0066ff)',
                color: maxWithdraw <= 0 ? '#444' : '#fff',
                border: 'none',
                padding: '12px 20px',
                borderRadius: '10px',
                fontSize: '0.75rem',
                fontWeight: 'bold',
                cursor: maxWithdraw <= 0 ? 'not-allowed' : 'pointer',
                fontFamily: 'monospace',
                whiteSpace: 'nowrap',
              }}
            >
              MAX
            </button>
          </div>
          {inputAmount && (
            <div style={{ marginTop: '8px', display: 'flex', justifyContent: 'space-between', fontSize: '0.7rem', fontFamily: 'monospace' }}>
              <span style={{ color: '#555' }}>手续费</span>
              <span style={{ color: '#ff4444' }}>-{FEE.toFixed(2)} TON</span>
            </div>
          )}
          {inputNum > 0 && inputNum <= maxWithdraw && (
            <div style={{ marginTop: '4px', display: 'flex', justifyContent: 'space-between', fontSize: '0.7rem', fontFamily: 'monospace' }}>
              <span style={{ color: '#555' }}>实际到账</span>
              <span style={{ color: '#0f5', fontWeight: 'bold' }}>{(inputNum - FEE).toFixed(4)} TON</span>
            </div>
          )}
          {!isAmountValid && inputNum > 0 && (
            <div style={{ marginTop: '8px', fontSize: '0.65rem', color: '#ff4444', fontFamily: 'monospace' }}>
              金额需在 {MIN_WITHDRAW} ~ {maxWithdraw.toFixed(4)} TON 之间
            </div>
          )}
        </div>

        <div style={{ marginBottom: '16px' }}>
          <label style={{ color: '#555', fontSize: '0.65rem', marginBottom: '8px', display: 'block', textTransform: 'uppercase', letterSpacing: '1px' }}>
            Withdrawal Wallet
          </label>

          {!walletConnected && (
            <div style={{
              background: '#0a0a0a', borderRadius: '10px', padding: '16px',
              border: '1px solid #1a1a1a', textAlign: 'center'
            }}>
              <p style={{ color: '#4a9eff', fontSize: '0.7rem', marginBottom: '12px' }}>
                🔵 请先连接 TON 钱包
              </p>
              <div style={{ display: 'flex', justifyContent: 'center' }}>
                <TonConnectButton />
              </div>
            </div>
          )}

          {walletConnected && fetching && (
            <div style={{
              background: '#0a0a0a', borderRadius: '10px', padding: '16px',
              border: '1px solid #1a1a1a', textAlign: 'center'
            }}>
              <p style={{ color: '#555', fontSize: '0.7rem' }}>⏳ 验证钱包绑定状态...</p>
            </div>
          )}

          {walletConnected && !fetching && !boundWallet && (
            <div style={{
              background: '#0a0a0a', borderRadius: '10px', padding: '16px',
              border: '1px solid #ff8c00', textAlign: 'center'
            }}>
              <div style={{
                color: '#0f5', fontSize: '0.7rem', fontFamily: 'monospace',
                wordBreak: 'break-all', marginBottom: '12px',
                background: '#111', padding: '10px', borderRadius: '8px'
              }}>
                {userAddress}
              </div>
              <p style={{ color: '#ff8c00', fontSize: '0.65rem', marginBottom: '10px' }}>
                ⚠️ 此钱包尚未绑定，绑定后可提现
              </p>
              <button
                onClick={handleBindWallet}
                disabled={isBinding}
                style={{
                  width: '100%',
                  background: isBinding ? '#333' : 'linear-gradient(135deg, #4a9eff, #0066ff)',
                  color: isBinding ? '#666' : '#fff',
                  border: 'none', padding: '12px', cursor: isBinding ? 'not-allowed' : 'pointer',
                  fontSize: '0.75rem', fontWeight: 'bold', borderRadius: '8px',
                  fontFamily: 'monospace', letterSpacing: '1px'
                }}
              >
                {isBinding ? '⏳ 绑定中...' : '🔗 一键绑定当前钱包'}
              </button>
            </div>
          )}

          {walletMatched && !fetching && (
            <div style={{
              background: '#0a0a0a', borderRadius: '10px', padding: '12px 14px',
              border: '1px solid #0f5', display: 'flex', justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '0.8rem' }}>✅</span>
                <span style={{ color: '#0f5', fontSize: '0.75rem', fontWeight: 'bold', fontFamily: 'monospace' }}>
                  {maskAddress(boundWallet)}
                </span>
              </div>
              <span style={{ color: '#0f5', fontSize: '0.6rem', background: 'rgba(0,255,85,0.1)', padding: '2px 8px', borderRadius: '4px' }}>
                已验证
              </span>
            </div>
          )}

          {walletMismatch && !fetching && (
            <div style={{
              background: '#1a0000', borderRadius: '10px', padding: '16px',
              border: '1px solid #ff4444', textAlign: 'center'
            }}>
              <div style={{ color: '#ffaaaa', fontSize: '0.65rem', marginBottom: '8px' }}>
                🔴 当前连接钱包与绑定钱包不一致
              </div>
              <div style={{
                fontSize: '0.65rem', fontFamily: 'monospace', marginBottom: '10px'
              }}>
                <div style={{ color: '#ff6666', background: '#0a0000', padding: '8px', borderRadius: '6px', wordBreak: 'break-all' }}>
                  <strong>已绑定:</strong> {maskAddress(boundWallet)}
                </div>
              </div>
              <button
                onClick={handleBindWallet}
                disabled={isBinding}
                style={{
                  width: '100%',
                  background: isBinding ? '#333' : 'linear-gradient(135deg, #ff4444, #cc0000)',
                  color: '#fff',
                  border: 'none', padding: '10px', cursor: isBinding ? 'not-allowed' : 'pointer',
                  fontSize: '0.7rem', fontWeight: 'bold', borderRadius: '8px',
                  fontFamily: 'monospace'
                }}
              >
                {isBinding ? '⏳' : '🔄 重新绑定为当前钱包'}
              </button>
            </div>
          )}
        </div>

        {walletMismatch && (
          <div style={{
            background: '#1a0000', borderRadius: '8px', padding: '10px',
            marginBottom: '12px', border: '1px solid #ff4444', textAlign: 'center'
          }}>
            <p style={{ color: '#ff4444', margin: 0, fontSize: '0.65rem', fontWeight: 'bold' }}>
              ⚠️ 请切换钱包或重新绑定后再提现
            </p>
          </div>
        )}

        {walletMatched && !confirmed && (
          <button
            onClick={handleSubmit}
            disabled={isDisabled}
            style={{
              width: '100%',
              background: isDisabled ? '#1a1a1a' : 'linear-gradient(135deg, #ffd700, #ff8c00)',
              color: isDisabled ? '#444' : '#000',
              border: 'none', padding: '16px',
              cursor: isDisabled ? 'not-allowed' : 'pointer',
              fontWeight: 'bold', fontSize: '0.85rem', borderRadius: '12px',
              fontFamily: 'monospace', letterSpacing: '1px',
            }}
          >
            {isDisabled ? '请输入有效金额' : '📋 下一步：确认提现'}
          </button>
        )}

        {walletMatched && confirmed && (
          <div>
            <div style={{
              background: '#0a0a0a', borderRadius: '12px', padding: '18px',
              marginBottom: '16px', border: '1px solid #ffd700'
            }}>
              <p style={{ color: '#ffd700', fontSize: '0.65rem', fontWeight: 'bold', margin: '0 0 12px 0', textAlign: 'center' }}>
                📋 提现确认
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '0.75rem', fontFamily: 'monospace' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#0f5' }}>
                  <span>提现金额</span>
                  <span>{inputNum.toFixed(4)} TON</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#ff4444' }}>
                  <span>手续费</span>
                  <span>-{FEE.toFixed(2)} TON</span>
                </div>
                <div style={{ height: '1px', background: '#1a1a1a', margin: '4px 0' }} />
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#ffd700', fontWeight: 'bold' }}>
                  <span>实际到账</span>
                  <span>{(inputNum - FEE).toFixed(4)} TON</span>
                </div>
              </div>
            </div>
            <button
              onClick={handleConfirmSend}
              disabled={isSubmitting}
              style={{
                width: '100%',
                background: isSubmitting ? '#1a1a1a' : 'linear-gradient(135deg, #00ff55, #00cc44)',
                color: isSubmitting ? '#444' : '#000',
                border: 'none', padding: '16px',
                cursor: isSubmitting ? 'not-allowed' : 'pointer',
                fontWeight: 'bold', fontSize: '0.9rem', borderRadius: '12px',
                fontFamily: 'monospace', letterSpacing: '1px',
                boxShadow: isSubmitting ? 'none' : '0 0 20px rgba(0,255,85,0.2)'
              }}
            >
              {isSubmitting ? '⏳ PROCESSING...' : '💸 CONFIRM WITHDRAWAL'}
            </button>
          </div>
        )}

        {walletMatched && (
          <div style={{ marginTop: '24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <span style={{ color: '#555', fontSize: '0.65rem', textTransform: 'uppercase', letterSpacing: '1px' }}>
                📜 最近提现记录
              </span>
              <button
                onClick={fetchHistory}
                style={{
                  background: 'transparent', border: 'none', color: '#4a9eff',
                  fontSize: '0.65rem', cursor: 'pointer', fontFamily: 'monospace'
                }}
              >
                🔄 刷新
              </button>
            </div>

            {historyLoading && (
              <div style={{ textAlign: 'center', padding: '20px', color: '#555', fontSize: '0.7rem' }}>
                 加载记录中...
              </div>
            )}

            {!historyLoading && history.length === 0 && (
              <div style={{
                background: '#0a0a0a', borderRadius: '10px', padding: '20px',
                border: '1px solid #1a1a1a', textAlign: 'center'
              }}>
                <p style={{ color: '#555', margin: 0, fontSize: '0.7rem' }}>暂无提现记录</p>
              </div>
            )}

            {!historyLoading && history.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '200px', overflowY: 'auto' }}>
                {history.map((record) => (
                  <div
                    key={record.id}
                    style={{
                      background: '#0a0a0a', borderRadius: '10px', padding: '12px 14px',
                      border: '1px solid #1a1a1a'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                      <span style={{ color: '#0f5', fontSize: '0.8rem', fontWeight: 'bold', fontFamily: 'monospace' }}>
                        {record.amount.toFixed(4)} TON
                      </span>
                      <span
                        style={{
                          fontSize: '0.6rem', fontWeight: 'bold', fontFamily: 'monospace',
                          background: `${getStatusColor(record.status)}22`,
                          color: getStatusColor(record.status),
                          padding: '2px 8px', borderRadius: '4px'
                        }}
                      >
                        {getStatusLabel(record.status)}
                      </span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ color: '#555', fontSize: '0.6rem', fontFamily: 'monospace' }}>
                        {maskAddress(record.wallet_address)}
                      </span>
                      <span style={{ color: '#333', fontSize: '0.6rem', fontFamily: 'monospace' }}>
                        {formatDate(record.created_at)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <p style={{ textAlign: 'center', color: '#333', fontSize: '0.6rem', marginTop: '14px', marginBottom: 0 }}>
          提现手续费: {FEE.toFixed(2)} DEPIN | 最低提现额: {MIN_WITHDRAW} DEPIN
        </p>
      </div>
    </div>
  );
}
