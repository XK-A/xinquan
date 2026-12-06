import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getOrSetServerCache, invalidateServerCache } from "@/lib/serverCache";

const createEventSchema = z.object({
  title: z.string().trim().min(3, "标题至少 3 字").max(120),
  summary: z.string().trim().min(4, "请填写一句话摘要").max(300),
  content: z.string().trim().min(6, "请填写正文详情").max(4000),
  category: z.enum(["ANNOUNCEMENT", "POLICY", "CALENDAR", "ACTIVITY"]),
  eventDate: z.string().min(4),
  location: z.string().trim().max(100).optional().default(""),
  pinned: z.boolean().optional().default(false),
});

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const category = searchParams.get("category") || "";
    const cacheKey = `events:public:${category || "all"}`;

    const events = await getOrSetServerCache(cacheKey, 10_000, async () =>
      prisma.campusEvent.findMany({
        where: category ? { category } : undefined,
        orderBy: [{ pinned: "desc" }, { eventDate: "asc" }],
        take: 100,
        include: {
          author: {
            select: {
              id: true,
              handle: true,
              displayName: true,
              avatarColor: true,
              role: true,
            },
          },
        },
      })
    );

    return NextResponse.json({ events });
  } catch (error) {
    console.error("GET /api/events error:", error);
    return NextResponse.json({ error: "加载校园大事失败" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user || user.role !== "OFFICIAL") {
      return NextResponse.json(
        { error: "仅校方官方账号可发布校园大事公告与日程" },
        { status: 403 }
      );
    }

    const body = await request.json();
    const parsed = createEventSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "参数无效" },
        { status: 400 }
      );
    }

    const eventDate = new Date(parsed.data.eventDate);
    if (Number.isNaN(eventDate.getTime())) {
      return NextResponse.json({ error: "日期格式无效" }, { status: 400 });
    }

    const event = await prisma.campusEvent.create({
      data: {
        authorId: user.id,
        title: parsed.data.title,
        summary: parsed.data.summary,
        content: parsed.data.content,
        category: parsed.data.category,
        eventDate,
        location: parsed.data.location,
        pinned: parsed.data.pinned,
      },
    });

    invalidateServerCache("events:");
    return NextResponse.json({ event }, { status: 201 });
  } catch (error) {
    console.error("POST /api/events error:", error);
    return NextResponse.json({ error: "发布校园大事失败" }, { status: 500 });
  }
}
