export const DEFAULT_SETTINGS = [
  {
    key: "publish.default_mode",
    value: "draft",
    description: "Публикация по умолчанию создаётся только как draft.",
  },
  {
    key: "publish.real_enabled",
    value: "false",
    description: "Реальная публикация отключена до завершения локального MVP.",
  },
  {
    key: "publish.confirmation_phrase",
    value: "PUBLISH",
    description: "Фраза, которую нужно ввести для подтверждения публикации.",
  },
  {
    key: "images.generation_enabled",
    value: "false",
    description: "Генерация изображений отключена; доступны только ручные ассеты и промпты.",
  },
  {
    key: "images.provider",
    value: "openai-compatible",
    description: "Провайдер генерации изображений. Секретный ключ хранится только в .env.",
  },
  {
    key: "images.model",
    value: "gpt-image-1",
    description: "Модель генерации изображений.",
  },
  {
    key: "images.base_url",
    value: "https://api.openai.com/v1",
    description: "Базовый URL API провайдера изображений.",
  },
  {
    key: "images.api_key_env",
    value: "IMAGE_PROVIDER_API_KEY",
    description: "Имя переменной окружения с ключом провайдера. Значение ключа в базе не хранится.",
  },
  {
    key: "images.max_file_mb",
    value: "10",
    description: "Максимальный размер загружаемого изображения, МБ.",
  },
  {
    key: "cms.provider",
    value: "wordpress",
    description: "Адаптер CMS. Первый реализованный адаптер — WordPress.",
  },
  {
    key: "cms.wordpress.base_url",
    value: "https://example.com",
    description: "Адрес сайта WordPress или URL до /wp-json.",
  },
  {
    key: "cms.wordpress.username",
    value: "",
    description: "Пользователь WordPress для Application Password.",
  },
  {
    key: "cms.wordpress.app_password_env",
    value: "WORDPRESS_APP_PASSWORD",
    description: "Имя переменной окружения с паролем приложения WordPress. Значение хранится только в .env.",
  },
  {
    key: "cms.publish_confirmation_required",
    value: "true",
    description: "Требовать диалог и фразу подтверждения перед публикацией.",
  },
  {
    key: "cms.timeout_ms",
    value: "20000",
    description: "Таймаут запросов к CMS, миллисекунды.",
  },
  {
    key: "research.source",
    value: "wordstat-browser",
    description: "Источник исследований: Wordstat через установленный браузерный skill.",
  },
  {
    key: "research.region",
    value: "Россия",
    description: "Регион Wordstat по умолчанию.",
  },
  {
    key: "research.api_import_enabled",
    value: "true",
    description: "Разрешить импорт результатов через локальный API (нужен токен в env).",
  },
  {
    key: "wordstat.manual_login",
    value: "required",
    description: "Для Wordstat нужна авторизованная сессия в браузере; вход выполняет человек.",
  },
  {
    key: "app.timezone",
    value: "Europe/Moscow",
    description: "Часовой пояс отображения дат.",
  },
  {
    key: "topics.score_weights",
    value: JSON.stringify({
      demand: 20,
      pain: 15,
      need: 10,
      product: 15,
      expertise: 10,
      competitorWeakness: 10,
      gap: 10,
      commercial: 5,
      uniqueness: 5,
    }),
    description:
      "Веса внутренней оценки приоритизации тем. Сумма должна быть 100%. Оценка не является вероятностью выхода в топ.",
  },
  {
    key: "content.workflow_mode",
    value: "SEMI_AUTOMATIC",
    description:
      "Режим контурного пайплайна: MANUAL — каждое действие по кнопке человека; SEMI_AUTOMATIC — после создания черновика рутинные проверки (факт-чек, редактура, критик) запускаются одной кнопкой «Проверить и улучшить статью», но ничего не утверждается без человека.",
  },
] as const;

export type SettingDefault = (typeof DEFAULT_SETTINGS)[number];
