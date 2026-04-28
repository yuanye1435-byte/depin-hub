export const dynamic = 'force-static';
import { NextResponse } from 'next/server';

export async function POST() {
    return NextResponse.json({ success: true, message: "🛠️ [Debug Mode] 模拟提现成功！(触发师父 10% 返佣逻辑)" });
}