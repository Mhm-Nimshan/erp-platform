import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Env } from '../../config/env';

/** Where document bytes live. Metadata, ownership and authorization stay in the database. */
export abstract class ObjectStorage {
  abstract put(key: string, data: Buffer, contentType: string): Promise<void>;
  abstract get(key: string): Promise<Buffer>;
  abstract delete(key: string): Promise<void>;
}

const SAFE_KEY = /^[A-Za-z0-9][A-Za-z0-9/_.-]{0,300}$/;

export function assertSafeKey(key: string): void {
  if (!SAFE_KEY.test(key) || key.includes('..') || key.includes('//') || key.endsWith('/')) {
    throw new Error('Unsafe storage key');
  }
}

/** Development driver: files on local disk, confined to one root directory. */
@Injectable()
export class LocalObjectStorage extends ObjectStorage {
  private readonly root: string;

  constructor(root: string) {
    super();
    this.root = path.resolve(root);
  }

  private resolve(key: string): string {
    assertSafeKey(key);
    const full = path.resolve(this.root, key);
    if (!full.startsWith(this.root + path.sep)) throw new Error('Unsafe storage key'); // belt and braces against traversal
    return full;
  }

  async put(key: string, data: Buffer): Promise<void> {
    const full = this.resolve(key);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, data, { flag: 'wx' }); // never overwrite an existing object
  }

  async get(key: string): Promise<Buffer> {
    return readFile(this.resolve(key)); // async so an unsafe key is a rejected promise, like every other failure
  }

  async delete(key: string): Promise<void> {
    await rm(this.resolve(key), { force: true });
  }
}

/** S3-compatible driver (AWS S3, MinIO, Garage, SeaweedFS, ...). Not yet exercised against a live service. */
export class S3ObjectStorage extends ObjectStorage {
  constructor(
    private readonly client: Pick<S3Client, 'send'>,
    private readonly bucket: string,
  ) {
    super();
  }

  async put(key: string, data: Buffer, contentType: string): Promise<void> {
    assertSafeKey(key);
    await this.client.send(new PutObjectCommand({
      Bucket: this.bucket, Key: key, Body: data, ContentType: contentType, ServerSideEncryption: undefined,
    }));
  }

  async get(key: string): Promise<Buffer> {
    assertSafeKey(key);
    const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    if (!res.Body) throw new Error('Empty object body');
    return Buffer.from(await res.Body.transformToByteArray());
  }

  async delete(key: string): Promise<void> {
    assertSafeKey(key);
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}

export const objectStorageProvider = {
  provide: ObjectStorage,
  inject: [ConfigService],
  useFactory: (config: ConfigService<Env, true>): ObjectStorage => {
    if (config.get('STORAGE_DRIVER', { infer: true }) === 's3') {
      const endpoint = config.get('S3_ENDPOINT', { infer: true });
      const accessKeyId = config.get('S3_ACCESS_KEY', { infer: true });
      const secretAccessKey = config.get('S3_SECRET_KEY', { infer: true });
      const bucket = config.get('S3_BUCKET', { infer: true });
      if (!bucket || !accessKeyId || !secretAccessKey) throw new Error('STORAGE_DRIVER=s3 requires S3_BUCKET, S3_ACCESS_KEY and S3_SECRET_KEY');
      const client = new S3Client({
        region: config.get('S3_REGION', { infer: true }), endpoint: endpoint || undefined,
        forcePathStyle: config.get('S3_FORCE_PATH_STYLE', { infer: true }),
        credentials: { accessKeyId, secretAccessKey },
      });
      return new S3ObjectStorage(client, bucket);
    }
    return new LocalObjectStorage(config.get('STORAGE_DIR', { infer: true }));
  },
};
