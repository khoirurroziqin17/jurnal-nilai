import { S3Client } from "@aws-sdk/client-s3";

export const s3Client = new S3Client({
  region: "us-east-1",
  endpoint: process.env.SEAWEED_S3_ENDPOINT!,
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.SEAWEED_ACCESS_KEY!,
    secretAccessKey: process.env.SEAWEED_SECRET_KEY!,
  },
});

export const BUCKET_NAME = process.env.SEAWEED_BUCKET_NAME || "soal-tugas";
