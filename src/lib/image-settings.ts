import { prisma } from "@/lib/db";

export type ImageProviderSettings = {
  provider: string;
  model: string;
  baseUrl: string;
  apiKeyEnv: string;
  maxFileMb: number;
  generationEnabled: boolean;
  apiKeyConfigured: boolean;
};

const DEFAULTS = {
  provider: "openai-compatible",
  model: "gpt-image-1",
  baseUrl: "https://api.openai.com/v1",
  apiKeyEnv: "IMAGE_PROVIDER_API_KEY",
  maxFileMb: 10,
  generationEnabled: false,
};

export async function getImageProviderSettings(
  projectId: string,
): Promise<ImageProviderSettings> {
  const settings = await prisma.setting.findMany({
    where: {
      projectId,
      key: {
        in: [
          "images.provider",
          "images.model",
          "images.base_url",
          "images.api_key_env",
          "images.max_file_mb",
          "images.generation_enabled",
        ],
      },
    },
    select: { key: true, value: true },
  });
  const values = Object.fromEntries(settings.map((setting) => [setting.key, setting.value]));
  const apiKeyEnv = values["images.api_key_env"] || DEFAULTS.apiKeyEnv;
  return {
    provider: values["images.provider"] || DEFAULTS.provider,
    model: values["images.model"] || DEFAULTS.model,
    baseUrl: values["images.base_url"] || DEFAULTS.baseUrl,
    apiKeyEnv,
    maxFileMb: Number(values["images.max_file_mb"] || DEFAULTS.maxFileMb),
    generationEnabled: values["images.generation_enabled"] === "true",
    apiKeyConfigured: Boolean(process.env[apiKeyEnv]?.trim()),
  };
}

export function imageApiKey(settings: ImageProviderSettings): string | null {
  return process.env[settings.apiKeyEnv]?.trim() || null;
}
