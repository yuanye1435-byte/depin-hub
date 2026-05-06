import { getTonCenterApiKey, getTonCenterJsonRpcUrl, getTonNetwork } from './ton-network';

let cachedWallet: any = null;
let cachedClient: any = null;

export async function getTonWalletAndClient(env: any) {
  if (cachedWallet && cachedClient) {
    const wallet = cachedWallet && typeof cachedWallet === 'object' && 'wallet' in cachedWallet
      ? (cachedWallet as any).wallet
      : cachedWallet;
    const keyPair = cachedWallet && typeof cachedWallet === 'object' && 'keyPair' in cachedWallet
      ? (cachedWallet as any).keyPair
      : undefined;
    return { wallet, client: cachedClient, keyPair };
  }

  const { mnemonicToWalletKey } = await import('@ton/crypto');
  const { WalletContractV4, TonClient } = await import('@ton/ton');

  const WITHDRAW_MNEMONIC = env.WITHDRAW_MNEMONIC ?? env.HOT_WALLET_MNEMONIC;
  if (!WITHDRAW_MNEMONIC) {
    throw new Error('Missing WITHDRAW_MNEMONIC');
  }

  const keyPair = await mnemonicToWalletKey(WITHDRAW_MNEMONIC.split(' '));
  const wallet = WalletContractV4.create({ publicKey: keyPair.publicKey, workchain: 0 });

  const network = getTonNetwork(env);
  const clientOptions: any = {
    endpoint: getTonCenterJsonRpcUrl(network),
    timeout: 30000
  };
  const apiKey = getTonCenterApiKey(env, network);
  if (apiKey) {
    clientOptions.apiKey = apiKey;
  }
  const client = new TonClient(clientOptions);

  cachedWallet = { wallet, keyPair };
  cachedClient = client;

  return { wallet, client, keyPair };
}

export function clearTonCache() {
  cachedWallet = null;
  cachedClient = null;
}
