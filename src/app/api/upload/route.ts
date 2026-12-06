import { NextResponse } from "next/server";
import crypto from "crypto";
import path from "path";
import { writeFile, mkdir } from "fs/promises";
import { getCurrentUser } from "@/lib/auth";
import { checkRateLimit } from "@/lib/serverCache";

/**
 * 校验真实二进制文件魔数（Magic Bytes），禁止依赖客户端可伪造的 Content-Type
 */
function detectImageByMagicBytes(
  buf: Buffer
): { ext: string; mime: string } | null {
  if (buf.length < 12) return null;

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: ".jpg", mime: "image/jpeg" };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: ".png", mime: "image/png" };
  }
  // GIF: GIF87a / GIF89a
  if (
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x38 &&
    (buf[4] === 0x37 || buf[4] === 0x39) &&
    buf[5] === 0x61
  ) {
    return { ext: ".gif", mime: "image/gif" };
  }
  // WebP: RIFF....WEBP
  if (
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  ) {
    return { ext: ".webp", mime: "image/webp" };
  }
  return null;
}

/**
 * 剥离 JPEG 中的 EXIF / GPS / XMP / 注释隐私段（APP1-APP15 & COM），保留 JFIF(APP0) 与图像数据
 */
function stripJpegExifMetadata(buf: Buffer): Buffer {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return buf;
  const chunks: Buffer[] = [buf.subarray(0, 2)];
  let offset = 2;

  while (offset + 1 < buf.length) {
    if (buf[offset] !== 0xff) {
      chunks.push(buf.subarray(offset));
      break;
    }
    const marker = buf[offset + 1];
    // SOS (Start of Scan) 之后为压缩图像流，直接保留剩余全部字节
    if (marker === 0xda) {
      chunks.push(buf.subarray(offset));
      break;
    }
    // 无长度字段的独立标记（RST0-RST7, EOI, TEM）
    if (marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      chunks.push(buf.subarray(offset, offset + 2));
      offset += 2;
      continue;
    }
    if (offset + 4 > buf.length) break;
    const segLen = buf.readUInt16BE(offset + 2);
    if (segLen < 2 || offset + 2 + segLen > buf.length) {
      chunks.push(buf.subarray(offset));
      break;
    }
    // 跳过 APP1~APP15 (0xE1-0xEF，包含 EXIF/GPS/XMP/ICC) 和 COM (0xFE)
    const isPrivacySegment =
      (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!isPrivacySegment) {
      chunks.push(buf.subarray(offset, offset + 2 + segLen));
    }
    offset += 2 + segLen;
  }

  return Buffer.concat(chunks);
}

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user || user.status !== "ACTIVE") {
      return NextResponse.json({ error: "请先登录认证账号" }, { status: 401 });
    }

    const rl = await checkRateLimit(`upload:${user.id}`, 20, 60);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `上传过于频繁，请 ${rl.retryAfterSec} 秒后再试` },
        { status: 429 }
      );
    }

    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "请选择图片文件" }, { status: 400 });
    }

    if (file.size > 5 * 1024 * 1024) {
      return NextResponse.json({ error: "单张图片不能超过 5MB" }, { status: 400 });
    }

    const rawBytes = Buffer.from(await file.arrayBuffer());
    const detected = detectImageByMagicBytes(rawBytes);
    if (!detected) {
      return NextResponse.json(
        { error: "文件二进制校验失败：仅支持真实 JPG / PNG / WebP / GIF 图片" },
        { status: 400 }
      );
    }

    const sanitizedBytes =
      detected.ext === ".jpg" ? stripJpegExifMetadata(rawBytes) : rawBytes;

    const fileName = `${Date.now()}-${crypto.randomBytes(6).toString("hex")}${detected.ext}`;
    const uploadDir = path.join(process.cwd(), "public", "uploads");
    await mkdir(uploadDir, { recursive: true });
    await writeFile(path.join(uploadDir, fileName), sanitizedBytes);

    // 统一通过专用路由提供带长效缓存的图片访问，兼容 Next.js standalone 容器部署
    return NextResponse.json(
      { url: `/api/uploads/${fileName}` },
      { status: 201 }
    );
  } catch (error) {
    console.error("Upload error:", error);
    return NextResponse.json({ error: "图片上传失败" }, { status: 500 });
  }
}
