import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getSiteConfig } from "@/lib/governance";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const [user, config] = await Promise.all([getCurrentUser(), getSiteConfig()]);
  const unreadNotifications = user
    ? await prisma.notification.count({
        where: { userId: user.id, read: false },
      })
    : 0;

  return NextResponse.json({
    user,
    unreadNotifications,
    config: {
      siteName: config.siteName,
      campusName: config.campusName,
      allowedEmailDomains: JSON.parse(config.allowedEmailDomains) as string[],
      enableEmailVerify: config.enableEmailVerify,
      enableCardVerify: config.enableCardVerify,
      enableInviteVerify: config.enableInviteVerify,
      likeWeight: config.likeWeight,
      viewWeight: config.viewWeight,
      gravity: config.gravity,
      feedbackTopN: config.feedbackTopN,
      responseSlaDays: config.responseSlaDays,
    },
  });
}
