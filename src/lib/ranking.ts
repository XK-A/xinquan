export interface RankingWeights {
  likeWeight: number;
  viewWeight: number;
  gravity: number;
}

export const DEFAULT_WEIGHTS: RankingWeights = {
  likeWeight: 10,
  viewWeight: 1,
  gravity: 1.5,
};

/**
 * 热榜计分公式（公开透明）：
 * HotScore = (L * W_L + V * W_V) / (T + 2)^G
 */
export function computeHotScore(
  likesCount: number,
  effectiveViews: number,
  createdAt: Date,
  weights: RankingWeights = DEFAULT_WEIGHTS
): number {
  const hoursAge = Math.max(0, (Date.now() - createdAt.getTime()) / 3_600_000);
  const numerator =
    likesCount * weights.likeWeight + effectiveViews * weights.viewWeight;
  const denominator = Math.pow(hoursAge + 2, weights.gravity);
  return Number((numerator / denominator).toFixed(4));
}

/**
 * 反映榜计分公式（当周无时间衰减，仅计认证学生互动）：
 * FeedbackScore = L_verified * W_L + V_verified * W_V
 */
export function computeFeedbackScore(
  likesCount: number,
  verifiedViews: number,
  weights: RankingWeights = DEFAULT_WEIGHTS
): number {
  return Number(
    (
      likesCount * weights.likeWeight +
      verifiedViews * weights.viewWeight
    ).toFixed(2)
  );
}

/**
 * 从正文中自动提取 #话题 或 #话题# 自由标签
 */
export function extractTagsFromContent(
  content: string,
  extraTags: string[] = []
): string[] {
  const tagSet = new Set<string>();
  const regex = /#([\p{L}\p{N}_\-]{1,24})#?/gu;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(content)) !== null) {
    const clean = match[1].trim();
    if (clean) tagSet.add(clean);
  }
  for (const raw of extraTags) {
    const clean = raw.replace(/^#+|#+$/g, "").trim();
    if (clean && clean.length <= 24) {
      tagSet.add(clean);
    }
  }
  return Array.from(tagSet).slice(0, 8);
}

/**
 * 计算 ISO 周标签（例如 2026-W49）
 */
export function getWeekLabel(date = new Date()): string {
  const tmp = new Date(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
  );
  const dayNum = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(
    ((tmp.getTime() - yearStart.getTime()) / 86400000 + 1) / 7
  );
  return `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}
