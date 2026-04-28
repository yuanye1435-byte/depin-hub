export const dynamic = 'force-static';
import { NextResponse } from 'next/server';

export async function POST(request: Request) {
    const { device_id } = await request.json();
    if ((global as any).mockDB && device_id) {
        (global as any).mockDB = (global as any).mockDB.map((d: any) =>
            d.id === device_id ? { ...d, tier: 'Pro', hashrate: 5.0 } : d
        );
    }
    return NextResponse.json({ success: true, message: "🛠️ [Debug Mode] 模拟升级 PRO 成功，算力已提升至 5.0x" });
}