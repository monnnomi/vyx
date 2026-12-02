// Local-only preview. Demo records and sign-in never enter production storage.
import { createStandaloneServer } from "../server/standalone.js";
import { createEditorialHandler } from "../server/editorial.js";
import { createEditorialStore } from "../server/editorial-store.js";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fail } from "../server/http.js";
const directory = await mkdtemp(join(tmpdir(), "vyx-editorial-preview-"));
const store = createEditorialStore(directory);
const coding = store.all().find((r) => r.slug === "coding"),
  agents = store.all().find((r) => r.slug === "agents"),
  images = store.all().find((r) => r.slug === "images");
const tool = store.save({
  kind: "tool",
  slug: "example-ai-assistant",
  status: "published",
  data: {
    title: "AI-ассистент для ваших задач",
    summary:
      "Демонстрационная карточка. Здесь редакция описывает сервис и подходящие сценарии работы.",
    categories: [coding.id],
    toolType: "Ассистент",
    demo: true,
    author: "Редакция VYX",
    body: "## Что здесь будет\nКарточка реального инструмента с проверенным описанием возможностей и ограничений.\n\n## Как выбрать\nСравните инструменты на одной небольшой задаче. Оцените результат и стоимость по фактическим условиям поставщика.",
  },
});
for (const [kind, slug, title, summary, category] of [
  [
    "review",
    "example-writing-assistant",
    "Как оценить AI-ассистента перед выбором",
    "На что смотреть при сравнении инструментов для повседневных задач.",
    coding,
  ],
  [
    "review",
    "example-agent-workspace",
    "Рабочее пространство для AI-агентов",
    "Какие вопросы стоит задать перед подключением нового инструмента.",
    agents,
  ],
  [
    "review",
    "example-image-workflow",
    "Инструмент для визуальных идей",
    "Макет редакционного обзора с возможностями и ограничениями.",
    images,
  ],
  [
    "guide",
    "example-first-agent",
    "От задачи к первому AI-агенту",
    "Демонстрация пошагового гайда с оглавлением, кодом и примечаниями.",
    agents,
  ],
  [
    "guide",
    "example-clear-prompt",
    "Как сформулировать понятный запрос",
    "Контекст, задача, ограничения и проверка результата.",
    coding,
  ],
  [
    "guide",
    "example-image-brief",
    "Подготовьте бриф для генерации изображения",
    "Идея, композиция и критерии результата в одном документе.",
    images,
  ],
]) {
  store.save({
    kind,
    slug,
    status: "published",
    data: {
      title,
      summary,
      author: "Редакция VYX",
      categories: [category.id],
      tags: [],
      tools: [tool.id],
      demo: true,
      featured: slug === "example-first-agent",
      difficulty: "Для начинающих",
      duration: "10 минут",
      requirements:
        "Это пример оформления. Перед публикацией замените демонстрационные блоки проверенным материалом.",
      body: '## Начните с конкретной задачи\nВыберите небольшой результат, который можно проверить. Укажите исходные данные и критерии качества.\n\n> [!NOTE] Этот материал показывает возможности редактора VYX. Он не является обзором конкретного сервиса.\n\n## Подготовьте контекст\n- Опишите цель.\n- Приложите исходные данные.\n- Укажите ожидаемый формат.\n\n## Проверьте результат\n| Критерий | Что проверить |\n| --- | --- |\n| Точность | Совпадение с исходными данными |\n| Полнота | Все ли требования выполнены |\n\n```javascript\nconst task = "Опишите задачу";\nconst context = "Добавьте исходные данные";\n```\n\n> [!WARNING] Не отправляйте пароли и приватные ключи в запросах к модели.\n\n## Следующий шаг\nПовторите задачу с уточнёнными требованиями и сравните результаты.',
    },
  });
}
const port = Number(process.env.PORT || 4197);
process.env.PUBLIC_APP_URL = "http://127.0.0.1:" + port;
const editorial = createEditorialHandler({
  directory,
  store,
  authenticate: async (req) => {
    if (!req.headers.cookie?.includes("vyx_editorial_preview=1"))
      fail(401, "Войдите в локальную демонстрацию.");
    return { id: "local-preview", name: "Редактор (локальная демонстрация)" };
  },
});
const server = createStandaloneServer({
  editorial,
  handlers: {
    "/preview-login": async (req, res) => {
      res.setHeader(
        "Set-Cookie",
        "vyx_editorial_preview=1; Path=/; HttpOnly; SameSite=Lax",
      );
      res.writeHead(302, { Location: "/editor" });
      res.end();
    },
  },
});
server.listen(port, "127.0.0.1", () =>
  console.log(
    `VYX AI preview http://127.0.0.1:${port}\nCMS http://127.0.0.1:${port}/preview-login\nIsolated storage ${directory}`,
  ),
);
process.on("SIGTERM", () =>
  server.close(() => {
    store.close();
    process.exit(0);
  }),
);
