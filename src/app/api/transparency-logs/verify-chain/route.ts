import { NextResponse } from "next/server";
import { verifyTransparencyChain } from "@/lib/transparency";
import { checkRateLimit, getClientIp } from "@/lib/serverCache";

export async function GET(request: Request) {
  try {
    const ip = getClientIp(request);
    const rl = await checkRateLimit(`transparency:verify:${ip}`, 20, 60);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "校验请求过于频繁，请稍后再试" },
        { status: 429 }
      );
    }

    const report = await verifyTransparencyChain();
    return NextResponse.json(report);
  } catch (error) {
    console.error("Verify chain error:", error);
    return NextResponse.json({ error: "校验日志链失败" }, { status: 500 });
  }
}
