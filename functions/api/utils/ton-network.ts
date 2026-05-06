import { DEFAULT_TON_RECEIVER_WALLET } from '../../../shared/ton-payments';

export type TonNetwork = 'mainnet' | 'testnet';

type TonNetworkEnv = {
  TON_NETWORK?: string;
  TONCENTER_API_KEY?: string;
  TON_API_KEY?: string;
  MAINNET_TON_API_KEY?: string;
  TESTNET_TON_API_KEY?: string;
  RECEIVER_WALLET?: string;
};

export function getTonNetwork(env: TonNetworkEnv): TonNetwork {
  return env.TON_NETWORK?.trim().toLowerCase() === 'mainnet' ? 'mainnet' : 'testnet';
}

export function getTonReceiverWallet(env: TonNetworkEnv): string {
  return env.RECEIVER_WALLET?.trim() || DEFAULT_TON_RECEIVER_WALLET;
}

export function getTonCenterApiKey(env: TonNetworkEnv, network = getTonNetwork(env)): string {
  return network === 'mainnet'
    ? (env.MAINNET_TON_API_KEY?.trim() || env.TON_API_KEY?.trim() || env.TONCENTER_API_KEY?.trim() || '')
    : (env.TESTNET_TON_API_KEY?.trim() || env.TON_API_KEY?.trim() || env.TONCENTER_API_KEY?.trim() || '');
}

export function getTonCenterTransactionsBaseUrl(network = 'testnet' as TonNetwork): string {
  return network === 'mainnet'
    ? 'https://toncenter.com/api/v2/getTransactions'
    : 'https://testnet.toncenter.com/api/v2/getTransactions';
}

export function getTonCenterJsonRpcUrl(network = 'testnet' as TonNetwork): string {
  return network === 'mainnet'
    ? 'https://toncenter.com/api/v2/jsonRPC'
    : 'https://testnet.toncenter.com/api/v2/jsonRPC';
}

export function buildTonCenterTransactionsUrl(
  walletAddress: string,
  env: TonNetworkEnv,
  limit = 20,
): string {
  const network = getTonNetwork(env);
  const apiKey = getTonCenterApiKey(env, network);
  let url = `${getTonCenterTransactionsBaseUrl(network)}?address=${encodeURIComponent(walletAddress)}&limit=${limit}`;

  if (apiKey) {
    url += `&api_key=${encodeURIComponent(apiKey)}`;
  }

  return url;
}
