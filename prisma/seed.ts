import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import {
  encryptRealIdentity,
  encryptWechatId,
  hashRealIdentity,
} from "../src/lib/crypto";
import { appendTransparencyLog } from "../src/lib/transparency";

const prisma = new PrismaClient();

async function main() {
  console.log("Seeding 信权 demo database...");

  // 1. SiteConfig
  await prisma.siteConfig.upsert({
    where: { id: "default" },
    update: {},
    create: {
      id: "default",
      siteName: "信权",
      campusName: "青梧大学",
      allowedEmailDomains: JSON.stringify([
        "edu.cn",
        "qingwu.edu.cn",
        "stu.qingwu.edu.cn",
      ]),
      enableEmailVerify: true,
      enableCardVerify: true,
      enableInviteVerify: true,
      likeWeight: 10,
      viewWeight: 1,
      gravity: 1.5,
      feedbackTopN: 10,
      responseSlaDays: 7,
      initialized: true,
    },
  });

  const existingUsers = await prisma.user.count();
  if (existingUsers > 0) {
    console.log("Database already seeded, skipping.");
    return;
  }

  const studentPass = await bcrypt.hash("student123", 10);
  const officialPass = await bcrypt.hash("official123", 10);
  const adminPass = await bcrypt.hash("admin123", 10);

  // 2. Demo Users (纯假名学生 / 蓝V校方官方 / 站点管理员)
  const student1 = await prisma.user.create({
    data: {
      handle: "midnight_cat",
      displayName: "林间夜猫",
      bio: "计算机系大三 | 希望北门路灯早点修好",
      avatarColor: "#1d4ed8",
      role: "STUDENT",
      passwordHash: studentPass,
      wechatEncrypted: encryptWechatId("qingwu_cat_2026"),
      allowWechatExchange: true,
      identityVault: {
        create: {
          verifyMethod: "EMAIL",
          identityHash: hashRealIdentity("2024010821@stu.qingwu.edu.cn"),
          encryptedRealIdentity: encryptRealIdentity(
            "EMAIL:2024010821@stu.qingwu.edu.cn | 学号:2024010821"
          ),
        },
      },
    },
  });

  const student2 = await prisma.user.create({
    data: {
      handle: "library_owl",
      displayName: "自习室猫头鹰",
      bio: "常驻主馆五楼东区，欢迎约自习和考研交流",
      avatarColor: "#0f766e",
      role: "STUDENT",
      passwordHash: studentPass,
      wechatEncrypted: encryptWechatId("owl_study_room"),
      allowWechatExchange: true,
      identityVault: {
        create: {
          verifyMethod: "STUDENT_CARD",
          identityHash: hashRealIdentity("CARD:2023041192"),
          encryptedRealIdentity: encryptRealIdentity(
            "STUDENT_CARD:2023041192 | 经管学院"
          ),
        },
      },
    },
  });

  const student3 = await prisma.user.create({
    data: {
      handle: "canteen_critic",
      displayName: "三食堂鉴赏家",
      bio: "记录青梧干饭日常，关注后勤与校园生活品质",
      avatarColor: "#b45309",
      role: "STUDENT",
      passwordHash: studentPass,
      allowWechatExchange: false,
      identityVault: {
        create: {
          verifyMethod: "INVITE_CODE",
          identityHash: hashRealIdentity("INVITE:QW-2026-0001"),
          encryptedRealIdentity: encryptRealIdentity(
            "INVITE_CODE:QW-2026-0001 | 2026秋季自治批次"
          ),
        },
      },
    },
  });

  const official = await prisma.user.create({
    data: {
      handle: "campus_office",
      displayName: "青梧大学校务公开办",
      bio: "青梧大学官方回应与公开治理窗口（蓝V认证，无删帖权限）",
      avatarColor: "#0369a1",
      role: "OFFICIAL",
      passwordHash: officialPass,
    },
  });

  const admin = await prisma.user.create({
    data: {
      handle: "agora_steward",
      displayName: "站务治理管理员",
      bio: "负责底线违规处置与学生证审核，所有操作实时公开至《站务透明度日志》",
      avatarColor: "#475569",
      role: "ADMIN",
      passwordHash: adminPass,
    },
  });

  // 3. Invite codes for demo registration
  await prisma.inviteCode.createMany({
    data: [
      {
        code: "AGORA-2026-DEMO1",
        batchNote: "体验演示批次（可直接用于邀请码注册）",
        createdById: admin.id,
      },
      {
        code: "AGORA-2026-DEMO2",
        batchNote: "2026秋季新生自发建站批次",
        createdById: admin.id,
      },
    ],
  });

  // 4. Feedback Cycles: 1 settled last week + 1 active this week
  const now = new Date();
  const prevCycleStart = new Date(now.getTime() - 17 * 86400_000);
  const prevCycleEnd = new Date(now.getTime() - 10 * 86400_000);

  const settledCycle = await prisma.feedbackCycle.create({
    data: {
      weekLabel: "2026-W48",
      startsAt: prevCycleStart,
      endsAt: prevCycleEnd,
      settledAt: prevCycleEnd,
      topN: 10,
      responseSlaDays: 7,
      status: "SETTLED",
    },
  });

  const currCycleStart = new Date(now.getTime() - 3 * 86400_000);
  const currCycleEnd = new Date(now.getTime() + 4 * 86400_000);

  const activeCycle = await prisma.feedbackCycle.create({
    data: {
      weekLabel: "2026-W49",
      startsAt: currCycleStart,
      endsAt: currCycleEnd,
      topN: 10,
      responseSlaDays: 7,
      status: "ACTIVE",
    },
  });

  // Helper to create tags
  async function attachTags(postId: string, tagNames: string[]) {
    for (const name of tagNames) {
      const tag = await prisma.tag.upsert({
        where: { name },
        update: {},
        create: { name },
      });
      await prisma.postTag.create({
        data: { postId, tagId: tag.id },
      });
    }
  }

  // 5. Settled Feedback Posts & Tickets (RESOLVED, IN_PROGRESS, OVERDUE)
  const settledPost1 = await prisma.post.create({
    data: {
      authorId: student2.id,
      content:
        "主图书馆期末周目前 22:00 就清场关门，很多同学晚课 21:30 才结束，根本来不及复习。建议在考试月期间把三楼和五楼开放至 23:30，或者开放通宵自习区！ #图书馆 #期末周",
      isFeedback: true,
      cycleId: settledCycle.id,
      effectiveViews: 642,
      verifiedViews: 580,
      likesCount: 186,
      commentsCount: 2,
      createdAt: new Date(now.getTime() - 14 * 86400_000),
    },
  });
  await attachTags(settledPost1.id, ["图书馆", "期末周"]);

  const ticket1 = await prisma.feedbackTicket.create({
    data: {
      cycleId: settledCycle.id,
      postId: settledPost1.id,
      rank: 1,
      snapshotScore: 2440,
      status: "RESOLVED",
      deadlineAt: new Date(now.getTime() - 3 * 86400_000),
      firstRespondedAt: new Date(now.getTime() - 7 * 86400_000),
      wasOverdue: false,
    },
  });

  await prisma.officialResponse.create({
    data: {
      ticketId: ticket1.id,
      authorId: official.id,
      status: "RESOLVED",
      content:
        "【校务公开办联席图书馆回应】经图书馆与后勤保障处联合评估，自 12 月 10 日起至本学期期末考试结束，主馆三楼东区与二楼研修厅延长开放至 23:30，同时教三楼 101-106 教室开放为 24 小时通宵自习室并配备保安巡逻与免费热水。具体开放时段已同步写入《校园大事》。",
      createdAt: new Date(now.getTime() - 7 * 86400_000),
    },
  });

  await prisma.satisfactionVote.createMany({
    data: [
      { ticketId: ticket1.id, userId: student1.id, choice: "SATISFIED" },
      { ticketId: ticket1.id, userId: student2.id, choice: "SATISFIED" },
      { ticketId: ticket1.id, userId: student3.id, choice: "SATISFIED" },
    ],
  });

  const settledPost2 = await prisma.post.create({
    data: {
      authorId: student1.id,
      content:
        "北苑 4 号楼、5 号楼每天晚上 23:00 准时断热水，实验室和社团晚归的同学经常只能洗冷水澡。希望至少将热水供应延长至次日 00:30，或者改由楼栋自主计费全天供应。 #宿舍热水 #北苑",
      isFeedback: true,
      cycleId: settledCycle.id,
      effectiveViews: 518,
      verifiedViews: 472,
      likesCount: 154,
      commentsCount: 1,
      createdAt: new Date(now.getTime() - 13 * 86400_000),
    },
  });
  await attachTags(settledPost2.id, ["宿舍热水", "北苑"]);

  const ticket2 = await prisma.feedbackTicket.create({
    data: {
      cycleId: settledCycle.id,
      postId: settledPost2.id,
      rank: 2,
      snapshotScore: 2012,
      status: "IN_PROGRESS",
      deadlineAt: new Date(now.getTime() - 3 * 86400_000),
      firstRespondedAt: new Date(now.getTime() - 5 * 86400_000),
      wasOverdue: false,
    },
  });

  await prisma.officialResponse.create({
    data: {
      ticketId: ticket2.id,
      authorId: official.id,
      status: "IN_PROGRESS",
      content:
        "【进展更新 1】已收到北苑同学诉求。由于涉及空气能热泵夜间电价与管道保温改造，我们已起草两个备选方案（延长至 00:30 vs 24小时独立计费），并已发起全校《公开投票》由同学们投票决定，投票结果具备约束力，将在 12 月下旬落地改造。",
      createdAt: new Date(now.getTime() - 5 * 86400_000),
    },
  });

  await prisma.satisfactionVote.createMany({
    data: [
      { ticketId: ticket2.id, userId: student1.id, choice: "SATISFIED" },
      { ticketId: ticket2.id, userId: student3.id, choice: "UNSATISFIED" },
    ],
  });

  // Overdue Ticket — demonstrates automatic public overdue warning!
  const settledPost3 = await prisma.post.create({
    data: {
      authorId: student3.id,
      content:
        "西门外电动车充电棚坏了整整三周，36 个插座里有一半扫码没反应，剩下的一到晚上就被占满，导致大家只能在路边乱停。已经在线下物业报修过两次但一直没有明确维修时间表。 #电动车充电 #后勤维修",
      isFeedback: true,
      cycleId: settledCycle.id,
      effectiveViews: 412,
      verifiedViews: 390,
      likesCount: 129,
      commentsCount: 1,
      createdAt: new Date(now.getTime() - 12 * 86400_000),
    },
  });
  await attachTags(settledPost3.id, ["电动车充电", "后勤维修"]);

  await prisma.feedbackTicket.create({
    data: {
      cycleId: settledCycle.id,
      postId: settledPost3.id,
      rank: 3,
      snapshotScore: 1680,
      status: "OVERDUE",
      deadlineAt: new Date(now.getTime() - 3 * 86400_000),
      wasOverdue: true,
    },
  });

  // 6. Current Week Active Posts (Hot + Active Feedback)
  const activeFeedback1 = await prisma.post.create({
    data: {
      authorId: student3.id,
      content:
        "建议三食堂二楼窗口公开每日食材溯源单和价格明细！这学期同样一份滑蛋饭分量明显缩水但价格涨了 2 元，希望能像一食堂那样贴出标准化克重公示，接受全校同学监督。 #食堂公示 #饮食服务",
      isFeedback: true,
      cycleId: activeCycle.id,
      effectiveViews: 285,
      verifiedViews: 248,
      likesCount: 92,
      commentsCount: 2,
      createdAt: new Date(now.getTime() - 6 * 3600_000),
    },
  });
  await attachTags(activeFeedback1.id, ["食堂公示", "饮食服务"]);

  const activeFeedback2 = await prisma.post.create({
    data: {
      authorId: student1.id,
      content:
        "教务系统选课页面每次抢课前 5 分钟必崩溃，建议在全校公选课阶段采用“抽签意愿填报制”代替拼网速抢课，并公开各门课程历年给分分布与往届评教摘要，打破信息差！ #选课改革 #教务公开",
      isFeedback: true,
      cycleId: activeCycle.id,
      effectiveViews: 340,
      verifiedViews: 312,
      likesCount: 118,
      commentsCount: 1,
      createdAt: new Date(now.getTime() - 18 * 3600_000),
    },
  });
  await attachTags(activeFeedback2.id, ["选课改革", "教务公开"]);

  const casualPost1 = await prisma.post.create({
    data: {
      authorId: student2.id,
      content:
        "今天下午四点半在银杏大道拍到的绝美落日！另外找 2 位下周六一起去参加开源黑客松的队友（会 React 或设计都可以），我开了「允许交换微信」，感兴趣的同学直接点我主页发起交换请求~ #青梧日常 #黑客松组队",
      isFeedback: false,
      effectiveViews: 196,
      verifiedViews: 162,
      likesCount: 64,
      commentsCount: 1,
      createdAt: new Date(now.getTime() - 2 * 3600_000),
    },
  });
  await attachTags(casualPost1.id, ["青梧日常", "黑客松组队"]);

  const quotePost = await prisma.post.create({
    data: {
      authorId: student1.id,
      quotePostId: activeFeedback2.id,
      content:
        "强烈附议！抽签志愿制 + 往届评教透明公开在好几所高校已经跑得很成熟了，能彻底消灭黄牛抢课脚本，大家一起点个赞把这条顶进本周反映榜 Top 10！ #选课改革",
      isFeedback: false,
      effectiveViews: 128,
      verifiedViews: 115,
      likesCount: 41,
      commentsCount: 0,
      createdAt: new Date(now.getTime() - 90 * 60_000),
    },
  });
  await attachTags(quotePost.id, ["选课改革"]);

  // Deleted post with transparent tombstone & hash-chained log
  const deletedPost = await prisma.post.create({
    data: {
      authorId: student3.id,
      content: "[已归档原始内容：包含他人真实姓名与手机号的未经核实挂人帖]",
      isFeedback: false,
      effectiveViews: 45,
      verifiedViews: 40,
      likesCount: 2,
      commentsCount: 0,
      status: "DELETED",
      deletedReason:
        "帖子正文中直接暴露了非公众人物同学的真实姓名、宿舍号与个人手机号，违反社区《禁止人肉与隐私曝光底线公约》第 2 条。",
      deletedByHandle: admin.handle,
      deletedAt: new Date(now.getTime() - 24 * 3600_000),
      createdAt: new Date(now.getTime() - 26 * 3600_000),
    },
  });

  // 7. Comments (including nested replies)
  const c1 = await prisma.comment.create({
    data: {
      postId: activeFeedback1.id,
      authorId: student2.id,
      content:
        "昨天刚在三食堂二楼打了滑蛋饭，确实比上个月少了快三分之一，支持明码标重！",
      createdAt: new Date(now.getTime() - 5 * 3600_000),
    },
  });
  await prisma.comment.create({
    data: {
      postId: activeFeedback1.id,
      authorId: student1.id,
      parentId: c1.id,
      content: "@library_owl 而且米饭以前免费续，现在也要另收一元了，顶上去让校方回应。",
      createdAt: new Date(now.getTime() - 4 * 3600_000),
    },
  });

  await prisma.comment.create({
    data: {
      postId: activeFeedback2.id,
      authorId: student3.id,
      content: "如果能公开课程往届评教摘要，选课踩雷率直接降一半！",
      createdAt: new Date(now.getTime() - 12 * 3600_000),
    },
  });

  await prisma.comment.create({
    data: {
      postId: casualPost1.id,
      authorId: student1.id,
      content: "我会 Next.js 和 Tailwind，已经给你发了交换微信请求啦！",
      createdAt: new Date(now.getTime() - 45 * 60_000),
    },
  });

  await prisma.comment.create({
    data: {
      postId: settledPost1.id,
      authorId: student1.id,
      content: "三天就给出落地日期和具体教室编号，这次回应效率点赞！",
      createdAt: new Date(now.getTime() - 6 * 86400_000),
    },
  });
  await prisma.comment.create({
    data: {
      postId: settledPost1.id,
      authorId: student3.id,
      content: "周结反映榜真的有用，比在表白墙吐槽一百遍管用多了。",
      createdAt: new Date(now.getTime() - 5 * 86400_000),
    },
  });

  // 8. Official Public Polls (linked to ticket2 + standalone)
  const poll1 = await prisma.poll.create({
    data: {
      creatorId: official.id,
      ticketId: ticket2.id,
      title: "关于北苑宿舍楼夜间热水供应改造方案的全校公开投票",
      description:
        "响应 2026-W48 期反映榜第 2 名提案，后勤保障处与财务处核算了两种可行方案。本次投票达到 20% 法定参与率后具有约束力，校方将严格按得票最高方案在 12 月下旬施工落地。",
      allowMultiple: false,
      quorumPercent: 20,
      isBinding: true,
      endsAt: new Date(now.getTime() + 5 * 86400_000),
      options: {
        create: [
          { label: "方案 A：保持现行水价不变，统一延长热水供应至次日 00:30", sortOrder: 1 },
          { label: "方案 B：改为全天 24 小时供应热水（热泵保温电费微调 +0.02元/升）", sortOrder: 2 },
          { label: "方案 C：维持现状（23:00 停止供应）", sortOrder: 3 },
        ],
      },
    },
    include: { options: true },
  });

  await prisma.pollVote.createMany({
    data: [
      { pollId: poll1.id, optionId: poll1.options[1].id, userId: student1.id },
      { pollId: poll1.id, optionId: poll1.options[0].id, userId: student2.id },
      { pollId: poll1.id, optionId: poll1.options[1].id, userId: student3.id },
    ],
  });

  const poll2 = await prisma.poll.create({
    data: {
      creatorId: official.id,
      title: "2027 春季学期校历：清明与五一调休安排民意征询",
      description:
        "教务处拟定春季学期校历草案，就周末补课与实验课顺延方式向全体认证学生征集民意参考。",
      allowMultiple: false,
      quorumPercent: 15,
      isBinding: false,
      endsAt: new Date(now.getTime() + 9 * 86400_000),
      options: {
        create: [
          { label: "严格按国家调休方案执行，周末补课", sortOrder: 1 },
          { label: "周末不集中补课，由任课教师自主安排线上/弹性补足课时", sortOrder: 2 },
        ],
      },
    },
    include: { options: true },
  });

  await prisma.pollVote.create({
    data: { pollId: poll2.id, optionId: poll2.options[1].id, userId: student2.id },
  });

  // 9. Campus Major Events
  await prisma.campusEvent.createMany({
    data: [
      {
        authorId: official.id,
        title: "【置顶公告】主图书馆期末月延长开放至 23:30 及通宵自习室启用通知",
        summary: "响应 W48 反映榜第 1 名提案，自 12 月 10 日起实施，附开放教室清单与夜间安全保障安排。",
        content:
          "根据 2026-W48 期反映榜必答清单落实安排，12 月 10 日至 1 月 15 日期间：\n1. 主图书馆三楼东区、二楼研修厅延长开放至 23:30；\n2. 教三楼 101-106 教室设为 24 小时通宵自习区，空调与直饮热水全天开放；\n3. 校内微循环接驳车夜间末班车延长至 23:45。",
        category: "ANNOUNCEMENT",
        eventDate: new Date(now.getTime() + 5 * 86400_000),
        location: "主图书馆 / 教三楼",
        pinned: true,
      },
      {
        authorId: official.id,
        title: "2026-2027 学年秋季学期期末考试周日程公布",
        summary: "公共必修课统考时间为 1 月 4 日至 1 月 15 日，考场座位表已开放查询。",
        content:
          "本学期期末考试周定于第 18-19 教学周进行。缓考申请须在考前 48 小时通过教务系统在线提交，无须线下跑腿盖章。",
        category: "CALENDAR",
        eventDate: new Date(now.getTime() + 28 * 86400_000),
        location: "全校教学楼",
        pinned: false,
      },
      {
        authorId: official.id,
        title: "《青梧大学学生社团经费透明公示办法（试行）》正式发布",
        summary: "全校学生组织与社团年度预算及报销摘要须按学期公开，接受全体同学质询。",
        content:
          "为推动校园组织透明化、反僵化运行，自 2027 年 1 月起，校学生会、社团联合会及所有获批校级经费的学生社团，均须在每学期末公开收支明细摘要。",
        category: "POLICY",
        eventDate: new Date(now.getTime() + 12 * 86400_000),
        location: "全校适用",
        pinned: false,
      },
      {
        authorId: official.id,
        title: "青梧开源校园黑客松 2026（Campus Open-Source Hackathon）",
        summary: "48 小时用代码改善校园生活，优胜作品可获学校计算中心服务器资源赞助。",
        content:
          "欢迎所有对开源软件、校园效率工具与公共治理感兴趣的同学自由组队参加！现场提供免费简餐与技术导师答疑。",
        category: "ACTIVITY",
        eventDate: new Date(now.getTime() + 8 * 86400_000),
        location: "创新创业中心报告厅",
        pinned: false,
      },
    ],
  });

  // 10. Mutual WeChat Exchange sample request (PENDING)
  await prisma.wechatExchangeRequest.create({
    data: {
      requesterId: student1.id,
      targetId: student2.id,
      postId: casualPost1.id,
      message: "你好！我熟悉 Next.js 和 Tailwind，想一起组队参加下周六的开源黑客松~",
      status: "PENDING",
    },
  });

  // 11. Hash-Chained Public Transparency Logs
  const log1 = await appendTransparencyLog(prisma, {
    actorId: admin.id,
    actorHandle: admin.handle,
    action: "UPDATE_GOVERNANCE_CONFIG",
    targetType: "CONFIG",
    targetId: "default",
    reason:
      "信权正式初始化上线：确立热榜衰减系数 G=1.5、点赞权重 10、有效点击权重 1、周结反映榜 Top 10 与校方 7 天回应期限。",
    metadata: { likeWeight: 10, viewWeight: 1, gravity: 1.5, feedbackTopN: 10, responseSlaDays: 7 },
    createdAt: new Date(now.getTime() - 18 * 86400_000),
  });

  const log2 = await appendTransparencyLog(prisma, {
    actorId: admin.id,
    actorHandle: admin.handle,
    action: "SETTLE_FEEDBACK_CYCLE",
    targetType: "CYCLE",
    targetId: settledCycle.id,
    reason:
      "2026-W48 反映榜按期自动周结：锁定前 3 条高赞高关注反映帖进入校方 7 日必答清单。",
    metadata: { weekLabel: settledCycle.weekLabel, ticketCount: 3 },
    createdAt: prevCycleEnd,
  });

  const log3 = await appendTransparencyLog(prisma, {
    actorId: admin.id,
    actorHandle: admin.handle,
    action: "DELETE_POST",
    targetType: "POST",
    targetId: deletedPost.id,
    reason:
      "帖子正文中直接暴露了非公众人物同学的真实姓名、宿舍号与个人手机号，违反社区《禁止人肉与隐私曝光底线公约》第 2 条。",
    metadata: { authorHandle: student3.handle },
    createdAt: new Date(now.getTime() - 24 * 3600_000),
  });

  await prisma.post.update({
    where: { id: deletedPost.id },
    data: { deletedLogId: log3.seq },
  });

  console.log(
    `Seed complete! Created 5 users, 8 posts, 3 transparency logs (latest seq #${log3.seq}, hash=${log3.entryHash.slice(0, 12)}..., first log #${log1.seq}, settle log #${log2.seq}).`
  );
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
