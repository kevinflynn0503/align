import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
const html = await readFile(new URL("./index.html", import.meta.url));
const server = createServer((request, response) => {
  if (request.url?.split("?", 1)[0] !== "/") {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  response.end(html);
});
server.listen(Number(process.env.PORT || 5188), process.env.HOST || "127.0.0.1", () => {
  console.log("Preview ready");
});
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => server.close(() => process.exit()));
