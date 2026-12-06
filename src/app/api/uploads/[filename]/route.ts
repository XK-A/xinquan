import { NextResponse } from "next/server";
import path from "path";
import { readFile } from "fs/promises";

const SAFE_FILENAME_RE = /^[0-9]+-[a-f0-9]+\.(jpg|png|webp|gif)$/;

const MIME_BY_EXT: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

/**
 * 专用安全图片服务路由：兼容 Next.js standalone 生产容器动态上传，带不可变强缓存与防路径穿越校验
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ filename: string }> }
) {
  const { filename } = await context.params;
  if (!SAFE_FILENAME_RE.test(filename)) {
    return NextResponse.json({ error: "无效文件名" }, { status: 400 });
  }

  const ext = path.extname(filename).toLowerCase();
  const contentType = MIME_BY_EXT[ext] || "application/octet-stream";
  const filePath = path.join(process.cwd(), "public", "uploads", filename);

  try {
    const data = await readFile(filePath);
    return new NextResponse(data, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "图片不存在" }, { status: 404 });
  }
}
