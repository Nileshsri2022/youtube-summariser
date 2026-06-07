import OpenAI from "openai";
import { prisma } from "./prisma";
import { encrypt, decrypt } from "./encryption";

const SERVICE_NAME = "openaicompatible";

export interface OpenAiCompatibleConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

function getAppSecret(): string {
  const secret = process.env.APP_SECRET;
  if (!secret) {
    throw new Error("APP_SECRET environment variable is not configured");
  }
  return secret;
}

export async function getOpenAiCompatibleConfig(
  userId: string
): Promise<OpenAiCompatibleConfig | null> {
  const secret = getAppSecret();

  const record = await prisma.userApiKey.findUnique({
    where: {
      userId_service: {
        userId,
        service: SERVICE_NAME,
      },
    },
  });

  if (!record) return null;

  try {
    const decrypted = decrypt(record.encryptedValue, secret);
    return JSON.parse(decrypted) as OpenAiCompatibleConfig;
  } catch {
    console.error(
      `Failed to decrypt/manage OpenAI-compatible config for user ${userId}`
    );
    return null;
  }
}

export async function setOpenAiCompatibleConfig(
  userId: string,
  config: OpenAiCompatibleConfig
): Promise<void> {
  const secret = getAppSecret();
  const encryptedValue = encrypt(JSON.stringify(config), secret);

  await prisma.userApiKey.upsert({
    where: {
      userId_service: {
        userId,
        service: SERVICE_NAME,
      },
    },
    update: { encryptedValue },
    create: {
      userId,
      service: SERVICE_NAME,
      encryptedValue,
    },
  });
}

export async function deleteOpenAiCompatibleConfig(
  userId: string
): Promise<void> {
  await prisma.userApiKey
    .delete({
      where: {
        userId_service: {
          userId,
          service: SERVICE_NAME,
        },
      },
    })
    .catch(() => {});
}

export async function isConfigured(userId: string): Promise<boolean> {
  const config = await getOpenAiCompatibleConfig(userId);
  return config !== null && config.apiKey.length > 0 && config.baseUrl.length > 0;
}

export function createClient(config: OpenAiCompatibleConfig): OpenAI {
  return new OpenAI({
    apiKey: config.apiKey,
    baseURL: config.baseUrl,
  });
}
