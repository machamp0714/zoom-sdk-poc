import { NextResponse } from 'next/server';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { verifySignature, urlValidationResponse } from '@/lib/zoom/webhook';
import { recordUpdate } from '@/lib/zoom/recording-store';

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function POST(request: Request) {
  const secret = process.env.ZOOM_WEBHOOK_SECRET_TOKEN;
  if (!secret) return NextResponse.json({ error: 'no secret' }, { status: 500 });

  const raw = await request.text();
  const ts = request.headers.get('x-zm-request-timestamp') ?? '';
  const sig = request.headers.get('x-zm-signature') ?? '';
  const evt = JSON.parse(raw);

  // URL 検証チャレンジは署名検証前に応答
  if (evt.event === 'endpoint.url_validation') {
    return NextResponse.json(urlValidationResponse(secret, evt.payload.plainToken));
  }

  if (!verifySignature(secret, ts, raw, sig)) {
    return NextResponse.json({ error: 'bad signature' }, { status: 401 });
  }

  if (evt.event === 'session.recording_completed') {
    const obj = evt.payload?.object ?? {};
    const sessionName: string = obj.session_name ?? obj.session_id ?? 'unknown';
    const files: any[] = obj.recording_files ?? [];
    const mp4 = files.find((f) => f.file_type === 'MP4') ?? files[0];
    recordUpdate(sessionName, {
      status: 'completed',
      completedAt: Date.now(),
      fileSize: mp4?.file_size,
      zoomDownloadUrl: mp4?.download_url,
    });

    // DL → minio 転送（download_token はトップレベル payload に含まれる）
    try {
      const token = evt.payload?.download_token ?? evt.download_token;
      const url = token ? `${mp4.download_url}?access_token=${token}` : mp4.download_url;
      const dl = await fetch(url);
      const buf = Buffer.from(await dl.arrayBuffer());
      const key = `zoom-poc/${sessionName}/${Date.now()}.mp4`;
      const s3 = new S3Client({
        endpoint: process.env.S3_ENDPOINT,
        region: process.env.S3_REGION,
        forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
        credentials: { accessKeyId: process.env.S3_ACCESS_KEY!, secretAccessKey: process.env.S3_SECRET! },
      });
      await s3.send(new PutObjectCommand({ Bucket: process.env.S3_BUCKET!, Key: key, Body: buf }));
      recordUpdate(sessionName, { status: 'transferred', storageKey: key });
    } catch (e) {
      recordUpdate(sessionName, { status: 'failed', error: String(e) });
    }
  }

  return NextResponse.json({ ok: true });
}
