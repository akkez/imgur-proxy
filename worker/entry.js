import welcome from "./public/index.html";
import worker from "./index.js";

export default {
  fetch(request, env, ctx) {
    if (
      new URL(request.url).pathname === "/" &&
      ["GET", "HEAD"].includes(request.method)
    ) {
      return new Response(request.method === "HEAD" ? null : welcome, {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-transform",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    return worker.fetch(request, env, ctx);
  },
};
