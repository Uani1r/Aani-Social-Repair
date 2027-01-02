import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

export type R2Config = {
  accountId: string;
  endpoint: string;
  region: "auto";
  accessKeyId: string;
  secretAccessKey: string;
  publicBucket: string;
  publicUrl: string;
  privateBucket: string | null;
};

function env(name: string): string {
  return (process.env[name] || "").trim();
}

/**
 * إعداد Cloudflare R2 من متغيرات البيئة فقط.
 * R2_PRIVATE_BUCKET اختيارية ولا تُستبدل تلقائياً بـ R2_PUBLIC_BUCKET.
 */
export function readR2Config(): R2Config | null {
  const accountId = env("R2_ACCOUNT_ID");
  const accessKeyId = env("R2_ACCESS_KEY_ID");
  const secretAccessKey = env("R2_SECRET_ACCESS_KEY");
  const publicBucket = env("R2_PUBLIC_BUCKET");
  const publicUrl = env("R2_PUBLIC_URL").replace(/\/+$/, "");
  if (!accountId || !accessKeyId || !secretAccessKey || !publicBucket || !publicUrl) {
    return null;
  }
  return {
    accountId,
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    region: "auto",
    accessKeyId,
    secretAccessKey,
    publicBucket,
    publicUrl,
    privateBucket: env("R2_PRIVATE_BUCKET") || null,
  };
}

export function createR2Client(config: R2Config): S3Client {
  return new S3Client({
    region: config.region,
    endpoint: config.endpoint,
    forcePathStyle: true,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });
}

function encodeObjectKey(objectKey: string): string {
  return objectKey
    .replace(/^\/+/, "")
    .split("/")
    .filter(Boolean)
    .map(segment => encodeURIComponent(segment))
    .join("/");
}

export function buildR2PublicUrl(config: R2Config, objectKey: string): string {
  return `${config.publicUrl}/${encodeObjectKey(objectKey)}`;
}

export type SignedPutUrl = {
  url: string;
  method: "PUT";
  headers: { "Content-Type": string };
  objectKey: string;
  contentType: string;
  publicUrl: string;
  expiresIn: number;
  expiresAt: string;
};

export async function createSignedPutUrl(
  config: R2Config,
  options: { objectKey: string; contentType: string; expiresIn?: number },
): Promise<SignedPutUrl> {
  const expiresIn = options.expiresIn ?? 300;
  const client = createR2Client(config);
  const command = new PutObjectCommand({
    Bucket: config.publicBucket,
    Key: options.objectKey,
    ContentType: options.contentType,
  });
  const url = await getSignedUrl(client, command, { expiresIn });
  return {
    url,
    method: "PUT",
    headers: { "Content-Type": options.contentType },
    objectKey: options.objectKey,
    contentType: options.contentType,
    publicUrl: buildR2PublicUrl(config, options.objectKey),
    expiresIn,
    expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
  };
}

/** رابط قراءة موقّع للحاوية الخاصة؛ يرفض بوضوح إن لم تُضبط R2_PRIVATE_BUCKET. */
export async function createSignedPrivateGetUrl(
  config: R2Config,
  options: { objectKey: string; expiresIn?: number },
): Promise<string> {
  if (!config.privateBucket) {
    throw new Error("R2_PRIVATE_BUCKET is not configured; cannot sign a private R2 read URL.");
  }
  const expiresIn = options.expiresIn ?? 3600;
  const client = createR2Client(config);
  const command = new GetObjectCommand({
    Bucket: config.privateBucket,
    Key: options.objectKey,
  });
  return getSignedUrl(client, command, { expiresIn });
}

/** الحذف في هذه المرحلة محصور في الحاوية العامة؛ لا يختار المستدعي الحاوية. */
export async function deleteR2Object(
  config: R2Config,
  options: { objectKey: string },
): Promise<void> {
  const client = createR2Client(config);
  await client.send(new DeleteObjectCommand({
    Bucket: config.publicBucket,
    Key: options.objectKey,
  }));
}
