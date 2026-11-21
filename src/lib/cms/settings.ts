import { prisma } from "@/lib/db";

export type CmsSettings = {
  provider: string;
  wordpress: {
    baseUrl: string;
    username: string;
    appPasswordEnv: string;
    appPasswordConfigured: boolean;
    connected: boolean;
  };
  publishConfirmationRequired: boolean;
  timeoutMs: number;
};

const DEFAULTS = {
  provider: "wordpress",
  baseUrl: "https://example.com",
  username: "",
  appPasswordEnv: "WORDPRESS_APP_PASSWORD",
  publishConfirmationRequired: true,
  timeoutMs: 20_000,
};

export async function getCmsSettings(projectId: string): Promise<CmsSettings> {
  const settings = await prisma.setting.findMany({
    where: {
      projectId,
      key: {
        in: [
          "cms.provider",
          "cms.wordpress.base_url",
          "cms.wordpress.username",
          "cms.wordpress.app_password_env",
          "cms.publish_confirmation_required",
          "cms.timeout_ms",
        ],
      },
    },
    select: { key: true, value: true },
  });
  const values = Object.fromEntries(settings.map((setting) => [setting.key, setting.value]));
  const appPasswordEnv = values["cms.wordpress.app_password_env"] || DEFAULTS.appPasswordEnv;
  const baseUrl = (values["cms.wordpress.base_url"] || DEFAULTS.baseUrl).replace(/\/$/, "");
  const username = values["cms.wordpress.username"] || DEFAULTS.username;
  return {
    provider: values["cms.provider"] || DEFAULTS.provider,
    wordpress: {
      baseUrl,
      username,
      appPasswordEnv,
      appPasswordConfigured: Boolean(process.env[appPasswordEnv]?.trim()),
      connected: Boolean(baseUrl && username && process.env[appPasswordEnv]?.trim()),
    },
    publishConfirmationRequired:
      (values["cms.publish_confirmation_required"] ?? "true") === "true",
    timeoutMs: Number(values["cms.timeout_ms"] || DEFAULTS.timeoutMs),
  };
}
