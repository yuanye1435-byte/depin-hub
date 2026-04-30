import { getHttpEndpoint } from "@orbs-network/ton-access";
import { TonClient, WalletContractV4, internal } from '@ton/ton';
import { mnemonicToPrivateKey } from '@ton/crypto';

const MNEMONIC = "child box poem advance inject tennis survey smooth under creek nest inquiry magic acoustic stamp river sun basic woman head leaf blame confirm gym";
const TARGET = "UQBx91a8jX2MHNxVGrtVAI0NCCt9X3F42dihso8P4FcxnDCM";

async function main() {
    try {
        const keyPair = await mnemonicToPrivateKey(MNEMONIC.split(" "));
        const walletContract = WalletContractV4.create({ workchain: 0, publicKey: keyPair.publicKey });
        const endpoint = await getHttpEndpoint({ network: "testnet" });
        const client = new TonClient({ endpoint });
        const wallet = client.open(walletContract);
        const seqno = await wallet.getSeqno();

        console.log("🚀 正在强发 1.0 TON，准备抓取深层报错...");
        await wallet.sendTransfer({
            seqno,
            secretKey: keyPair.secretKey,
            messages: [internal({
                to: TARGET,
                value: "100000000", // 1.0 TON
                bounce: false,
                body: "CrashTest"
            })]
        });
        console.log("🟩 竟然成功了？如果是这样，说明是 Cloudflare 拦截了！");
    } catch (e) {
        console.log("=========================================");
        console.log("🔥 底层真实死因被扒出来了：");
        if (e.response && e.response.data) {
            console.log(JSON.stringify(e.response.data, null, 2));
        } else {
            console.log(e);
        }
        console.log("=========================================");
    }
}
main();