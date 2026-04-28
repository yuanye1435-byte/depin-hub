export const dynamic = 'force-static';
import { NextResponse } from 'next/server';

export async function GET() {
    const mockData = [
        { id: 1, user_id: '8790610473', device_name: "YuanYe-Flow-Z13", earnings: 0.88, status: "online" },
        { id: 2, user_id: '8790610473', device_name: "696-Debug-Node", earnings: 0.003, status: "online" }
    ];
    return NextResponse.json(mockData);
}