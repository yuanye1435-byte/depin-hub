import { Cell } from '@ton/core';
import { buildTonCenterTransactionsUrl, getTonNetwork, getTonReceiverWallet, type TonNetwork } from './ton-network';

type TonMessage = {
  value?: string | number;
  msg_data?: string;
  message?: string;
  body?: string;
};

type TonTransaction = {
  hash: string;
  value?: string | number;
  in_msg?: TonMessage;
  out_msgs?: TonMessage[];
  utime?: number;
};

type ToncenterResponse = {
  ok?: boolean;
  result?: TonTransaction[];
};

type TonTransactionEnv = Parameters<typeof getTonNetwork>[0];

export function normalizeTonTransactionHash(hash: string): string {
  return hash.trim().toLowerCase().replace(/^0x/, '');
}

export function decodeTransactionHash(boc: string): string {
  try {
    return normalizeTonTransactionHash(Cell.fromBase64(boc).hash().toString('hex'));
  } catch {
    return normalizeTonTransactionHash(boc.substring(0, 64));
  }
}

export function decodeCommentFromBoc(base64Data: string): string | null {
  try {
    const cell = Cell.fromBase64(base64Data);
    const slice = cell.beginParse();
    if (slice.loadUint(32) === 0) {
      return slice.loadStringTail();
    }
    return null;
  } catch {
    return null;
  }
}

function matchesExpectedAmount(tx: TonTransaction, expectedAmount: string): boolean {
  const candidates: Array<string | number | undefined> = [
    tx.in_msg?.value,
    tx.value,
    ...(tx.out_msgs || []).map((out) => out?.value),
  ];

  return candidates.some((value) => value !== undefined && value !== null && String(value) === expectedAmount);
}

function extractTransactionComment(tx: TonTransaction): string | null {
  const inbound = tx.in_msg;
  if (!inbound) {
    return null;
  }

  if (typeof inbound.msg_data === 'string' && inbound.msg_data) {
    const decoded = decodeCommentFromBoc(inbound.msg_data);
    if (decoded) {
      return decoded;
    }
  }

  if (typeof inbound.message === 'string' && inbound.message.trim()) {
    return inbound.message;
  }

  if (typeof inbound.body === 'string' && inbound.body.trim()) {
    return inbound.body;
  }

  return null;
}

async function fetchTonTransactions(
  env: TonTransactionEnv,
  walletAddress: string,
  limit: number,
): Promise<TonTransaction[] | null> {
  const url = buildTonCenterTransactionsUrl(walletAddress, env, limit);
  const response = await fetch(`${url}&_ts=${Date.now()}`, {
    cache: 'no-store',
    headers: {
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      Pragma: 'no-cache',
      Expires: '0',
    },
  });

  if (!response.ok) {
    return null;
  }

  const payload = await response.json() as ToncenterResponse;
  if (!payload || !Array.isArray(payload.result)) {
    return null;
  }

  return payload.result;
}

function findMatchingTransaction(
  transactions: TonTransaction[],
  expectedHash: string,
  expectedAmount: string,
  expectedComment: string,
  nowSec: number,
  timeoutSec: number,
): TonTransaction | null {
  for (const transaction of transactions) {
    if (normalizeTonTransactionHash(transaction.hash) !== expectedHash) {
      continue;
    }

    const txTime = Number(transaction.utime || 0);
    if (txTime > 0 && nowSec - txTime > timeoutSec) {
      continue;
    }

    if (!matchesExpectedAmount(transaction, expectedAmount)) {
      continue;
    }

    if (extractTransactionComment(transaction) !== expectedComment) {
      continue;
    }

    return transaction;
  }

  return null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function verifyTonTransactionOnChain(
  env: TonTransactionEnv,
  options: {
    transactionBoc: string;
    expectedAmount: string;
    expectedComment: string;
    receiverWallet?: string;
    attempts?: number;
    pollDelayMs?: number;
    timeoutSec?: number;
    limit?: number;
  },
): Promise<{
  txHash: string;
  network: TonNetwork;
  receiverWallet: string;
}> {
  const txHash = decodeTransactionHash(options.transactionBoc);
  if (txHash.length < 32) {
    throw new Error('无效的交易凭证');
  }

  const network = getTonNetwork(env);
  const receiverWallet = options.receiverWallet || getTonReceiverWallet(env);
  const attempts = Math.max(1, options.attempts || 1);
  const pollDelayMs = Math.max(0, options.pollDelayMs || 0);
  const timeoutSec = Math.max(60, options.timeoutSec || 3600);
  const limit = Math.max(1, options.limit || 20);

  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const transactions = await fetchTonTransactions(env, receiverWallet, limit);
      if (transactions) {
        const match = findMatchingTransaction(
          transactions,
          txHash,
          options.expectedAmount,
          options.expectedComment,
          Math.floor(Date.now() / 1000),
          timeoutSec,
        );
        if (match) {
          return {
            txHash,
            network,
            receiverWallet,
          };
        }
      }
    } catch (e) {
      console.warn(`[verifyTonTransactionOnChain] attempt ${attempt + 1}/${attempts} failed`, e instanceof Error ? e.message : String(e));
    }

    if (attempt < attempts - 1 && pollDelayMs > 0) {
      await sleep(pollDelayMs);
    }
  }

  throw new Error('未找到与当前交易哈希匹配的链上支付记录');
}
