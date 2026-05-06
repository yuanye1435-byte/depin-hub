import { HttpError, jsonResponse, unknownErrorToResponse } from './utils/http';
import { getMembershipStatusFromUser } from './utils/membership';
import { issueCommissionRewards } from './utils/rewards';
import { requireTelegramUser } from './utils/telegram';
import { getTonReceiverWallet } from './utils/ton-network';
import { verifyTonTransactionOnChain } from './utils/ton-transactions';
import { buildUserMatchClause, findUserByExternalId, getDirectInviter, getUserMatchBindings } from './utils/user';
import {
  buildMembershipUpgradeComment,
  UPGRADE_PAYMENT_AMOUNT_NANO,
} from '../../shared/ton-payments';

export async function onRequestPost(context: {
  request: Request;
  env: {
    RECEIVER_WALLET?: string;
    TON_NETWORK?: string;
    TONCENTER_API_KEY?: string;
    TON_API_KEY?: string;
    MAINNET_TON_API_KEY?: string;
    TESTNET_TON_API_KEY?: string;
    BOT_TOKEN: string;
    DB: D1_BINDING;
  };
}) {
  const { request, env } = context;

  try {
    const { verifiedUser } = await requireTelegramUser(context);

    const body = await request.json() as { tg_id: string; transaction_boc: string; amount: string };
    const { tg_id, transaction_boc, amount } = body;

    if (!tg_id || !transaction_boc || !amount) {
      throw new HttpError(400, '缺少必要参数');
    }

    if (tg_id !== verifiedUser.user_id) {
      throw new HttpError(403, '用户不匹配');
    }

    const expectedAmount = UPGRADE_PAYMENT_AMOUNT_NANO;
    if (String(amount) !== expectedAmount) {
      throw new HttpError(400, '支付金额不匹配');
    }

    const expectedComment = buildMembershipUpgradeComment(tg_id);
    const verifiedPayment = await verifyTonTransactionOnChain(env, {
      transactionBoc: transaction_boc,
      expectedAmount,
      expectedComment,
      receiverWallet: getTonReceiverWallet(env),
      attempts: 2,
      pollDelayMs: 1500,
      timeoutSec: 3600,
      limit: 20,
    }).catch((e) => {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes('未找到') || msg.includes('无效的交易凭证')) {
        return null;
      }
      throw e;
    });

    if (!verifiedPayment) {
      throw new HttpError(400, '未在链上找到匹配的支付交易');
    }

    const alreadyUsed = await env.DB.prepare('SELECT 1 FROM transactions WHERE tx_hash = ?').bind(verifiedPayment.txHash).first();

    if (alreadyUsed) {
      throw new HttpError(400, '该交易已被使用，请勿重复提交');
    }

    const userInfo = await findUserByExternalId(env.DB, tg_id, 'is_pro');
    if (userInfo?.is_pro === 1 || userInfo?.is_pro === '1' || userInfo?.is_pro === true) {
      throw new HttpError(400, '您已经是 PRO 用户');
    }

    await env.DB.exec('BEGIN');
    try {
      await env.DB.prepare(
        "INSERT INTO transactions (tx_hash, user_id, amount, type, status, created_at) VALUES (?, ?, ?, 'upgrade', 'confirmed', datetime('now'))"
      ).bind(verifiedPayment.txHash, tg_id, amount).run();

      const userUpdate = await env.DB.prepare(
        `UPDATE users SET is_pro = 1 WHERE ${buildUserMatchClause()} AND COALESCE(is_pro, 0) = 0`
      ).bind(...getUserMatchBindings(tg_id)).run();

      if (Number((userUpdate as any)?.meta?.changes || 0) === 0) {
        throw new Error('升级状态写入失败');
      }

      const referredBy = await getDirectInviter(env.DB, tg_id);

      if (referredBy && referredBy !== tg_id) {
        const referredByB = await getDirectInviter(env.DB, String(referredBy));
        const secondLevelInviterInfo = referredByB
          ? await findUserByExternalId(env.DB, String(referredByB), 'is_pro')
          : null;
        const secondLevelMembership = getMembershipStatusFromUser(secondLevelInviterInfo);

        await issueCommissionRewards(env.DB, tg_id, [
          { toUserId: String(referredBy), amount: 0.002, level: 1 },
          {
            toUserId: secondLevelMembership.capabilities.referralDepth > 1 ? String(referredByB || '') : '',
            amount: 0.0005,
            level: 2,
          },
        ]);
      }

      await env.DB.exec('COMMIT');
    } catch (dbError) {
      await env.DB.exec('ROLLBACK');
      throw dbError;
    }

    return jsonResponse({
      success: true,
      message: '升级成功！PRO 权益已永久保存至数据库，分红已发放到师傅账上。'
    });

  } catch (err: unknown) {
    return unknownErrorToResponse(err);
  }
}

interface D1_RESULT { results?: Array<Record<string, unknown>> }
interface D1_STMT { bind(...v: unknown[]): D1_STMT; run(): Promise<unknown>; first(): Promise<Record<string, any> | null> }
interface D1_BINDING {
  exec(query: string): Promise<unknown>;
  prepare(q: string): D1_STMT;
  batch(stmts: D1_STMT[]): Promise<D1_RESULT[]>;
}
