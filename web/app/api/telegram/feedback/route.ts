import { callBot } from "../bot";

const headers = { "Cache-Control": "no-store" };
const empty = (status: number) => new Response(null, { status, headers });
const validId = /^[A-Z2-7]{26,64}$/;

function crossSite(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  return site && site !== "same-origin";
}

export async function GET(request: Request) {
  if (crossSite(request)) return empty(403);
  const ru = new URL(request.url).searchParams.get("lang") === "ru";
  try {
    const response = await callBot(ru ? "feedback?lang=ru" : "feedback?lang=en");
    if (!response.ok) return empty(response.status === 429 ? 429 : 503);
    const { id, image, audio } = await response.json();
    if (typeof id !== "string" || !validId.test(id) || typeof image !== "string" || typeof audio !== "string") {
      return empty(503);
    }
    return Response.json({ id, image, audio }, { headers });
  } catch {
    return empty(503);
  }
}

export async function POST(request: Request) {
  if (crossSite(request)) return empty(403);
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return empty(415);
  const limit = 16 * 1024;
  if (Number(request.headers.get("content-length")) > limit) return empty(413);
  // Enforce the limit for streamed requests without Content-Length too.
  let bytes = 0;
  const body = request.body?.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      bytes += chunk.byteLength;
      if (bytes > limit) controller.error(new Error("Body too large"));
      else controller.enqueue(chunk);
    },
  }));
  const input = await new Response(body).json().catch(() => null);
  if (bytes > limit) return empty(413);
  const { id, answer, message } = input ?? {};
  if (typeof id !== "string" || !validId.test(id) || typeof answer !== "string" || !/^\d{5}$/.test(answer) ||
      typeof message !== "string" || !message.trim() || message.length > 2000) return empty(400);

  try {
    const response = await callBot("feedback", { id, answer, message: message.trim() });
    return empty([204, 422, 429].includes(response.status) ? response.status : 503);
  } catch {
    return empty(503);
  }
}
