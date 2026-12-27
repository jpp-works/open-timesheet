import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/server/auth/better-auth";
import { isPublicAuthEndpoint } from "@/server/auth/public-endpoints";

const handler = toNextJsHandler(auth);

/** Only the addresses the app uses reach Better Auth; the others do not exist. */
async function guarded(request: Request, next: (request: Request) => Promise<Response>) {
  if (!isPublicAuthEndpoint(request.method, request.url)) {
    return new Response("Not Found", { status: 404 });
  }
  return next(request);
}

export const GET = (request: Request) => guarded(request, handler.GET);
export const POST = (request: Request) => guarded(request, handler.POST);
