import { getCmsSettings, type CmsSettings } from "@/lib/cms/settings";
import type { CmsAdapter } from "@/lib/cms/types";
import { WordPressAdapter } from "@/lib/cms/wordpress";

export type CmsAdapterContext =
  | { ok: true; adapter: CmsAdapter; settings: CmsSettings }
  | { ok: false; error: string };

export async function getCmsAdapter(projectId: string): Promise<CmsAdapterContext> {
  const settings = await getCmsSettings(projectId);
  if (settings.provider !== "wordpress") {
    return { ok: false, error: `Провайдер CMS «${settings.provider}» пока не подключён.` };
  }
  if (!settings.wordpress.baseUrl) {
    return { ok: false, error: "Не задан base URL WordPress." };
  }
  if (!settings.wordpress.username) {
    return { ok: false, error: "Не задан пользователь WordPress." };
  }
  const appPassword = process.env[settings.wordpress.appPasswordEnv]?.trim();
  if (!appPassword) {
    return {
      ok: false,
      error: `Пароль приложения не задан в .env (${settings.wordpress.appPasswordEnv}).`,
    };
  }
  return {
    ok: true,
    settings,
    adapter: new WordPressAdapter({
      baseUrl: settings.wordpress.baseUrl,
      username: settings.wordpress.username,
      appPassword,
      timeoutMs: settings.timeoutMs,
    }),
  };
}
