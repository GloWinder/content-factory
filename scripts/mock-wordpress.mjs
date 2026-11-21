#!/usr/bin/env node
import { createServer } from "node:http";

const PORT = Number(process.env.MOCK_WORDPRESS_PORT || 3999);
const posts = new Map();
const media = new Map();
let nextPostId = 101;
let nextMediaId = 501;

const categories = [
  { id: 1, name: "Аналитика", slug: "analytics", count: 4 },
  { id: 2, name: "Производство", slug: "production", count: 3 },
];
const tags = [
  { id: 11, name: "KPI", slug: "kpi", count: 5 },
  { id: 12, name: "Дашборд", slug: "dashboard", count: 3 },
];

function json(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(data));
}

function postShape(post) {
  return {
    id: post.id,
    slug: post.slug,
    status: post.status,
    link: post.link,
    modified: post.modified,
    title: { rendered: post.title },
    content: { rendered: post.content },
  };
}

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks);
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, `http://localhost:${PORT}`);
  const path = url.pathname;
  const method = request.method || "GET";

  if (!request.headers.authorization) {
    return json(response, 401, { code: "rest_forbidden", message: "Authorization required" });
  }

  if (path === "/wp-json/wp/v2/users/me" && method === "GET") {
    return json(response, 200, {
      id: 1,
      name: "Mock WordPress Editor",
      url: `http://localhost:${PORT}`,
    });
  }
  if (path === "/wp-json/wp/v2/categories" && method === "GET") {
    return json(response, 200, categories);
  }
  if (path === "/wp-json/wp/v2/tags" && method === "GET") {
    return json(response, 200, tags);
  }
  if (path === "/wp-json/wp/v2/posts" && method === "GET") {
    const slug = url.searchParams.get("slug");
    const result = [...posts.values()].filter((post) => !slug || post.slug === slug);
    return json(response, 200, result.map(postShape));
  }
  if (path === "/wp-json/wp/v2/posts" && method === "POST") {
    const body = JSON.parse((await readBody(request)).toString("utf8") || "{}");
    const id = nextPostId++;
    const post = {
      id,
      title: body.title || "Без названия",
      slug: body.slug || `post-${id}`,
      content: body.content || "",
      status: body.status || "draft",
      link: `http://localhost:${PORT}/?p=${id}`,
      modified: new Date().toISOString(),
    };
    posts.set(id, post);
    return json(response, 201, postShape(post));
  }
  const postMatch = path.match(/^\/wp-json\/wp\/v2\/posts\/(\d+)$/);
  if (postMatch && method === "GET") {
    const post = posts.get(Number(postMatch[1]));
    if (!post) return json(response, 404, { message: "Post not found" });
    return json(response, 200, postShape(post));
  }
  if (postMatch && method === "POST") {
    const post = posts.get(Number(postMatch[1]));
    if (!post) return json(response, 404, { message: "Post not found" });
    const body = JSON.parse((await readBody(request)).toString("utf8") || "{}");
    Object.assign(post, body, { modified: new Date().toISOString() });
    if (body.status) post.status = body.status;
    if (body.slug) post.slug = body.slug;
    return json(response, 200, postShape(post));
  }
  if (path === "/wp-json/wp/v2/media" && method === "POST") {
    const body = await readBody(request);
    const id = nextMediaId++;
    const item = {
      id,
      source_url: `http://localhost:${PORT}/uploads/mock-${id}.png`,
      bytes: body.length,
    };
    media.set(id, item);
    return json(response, 201, item);
  }
  const mediaMatch = path.match(/^\/wp-json\/wp\/v2\/media\/(\d+)$/);
  if (mediaMatch && method === "POST") {
    const item = media.get(Number(mediaMatch[1]));
    if (!item) return json(response, 404, { message: "Media not found" });
    const body = JSON.parse((await readBody(request)).toString("utf8") || "{}");
    return json(response, 200, { ...item, ...body });
  }
  if (path === "/__state" && method === "GET") {
    return json(response, 200, {
      posts: [...posts.values()],
      media: [...media.values()],
    });
  }

  return json(response, 404, { code: "rest_no_route", message: `No route for ${method} ${path}` });
});

server.listen(PORT, () => {
  console.log(`Mock WordPress listening on http://localhost:${PORT}`);
});
