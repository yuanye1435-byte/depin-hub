export const dynamic = 'force-static';
import { NextResponse } from 'next/server';

export async function POST() {
    if ((global as any).mockDB) {
        const baseYield = 0.0005 + Math.random() * 0.0002;
        (global as any).mockDB = (global as any).mockDB.map((d: any) => ({
            ...d,
            earnings: d.earnings + (baseYield * (d.hashrate || 1.0))
        }));
    }
    return NextResponse.json({ success: true, message: "🛠️ [Debug Mode] 全网设备算力已结算，收益已增加" });
}