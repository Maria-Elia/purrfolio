import { QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { vi } from "vitest";
import { makeQueryClient } from "../api/client";
import App from "../App";
import { SETTINGS } from "./data";

export interface Call {
  method: string;
  path: string;
  search: string;
  body: unknown;
}

/** An answer: a body (status 200), a status number, or [status, body]. */
type Answer = object | number | [number, unknown];
type Routes = Record<string, Answer | ((call: Call) => Answer)>;

/** Replace fetch. Routes look like "GET /api/me". Anything not listed answers 404.
 * Nobody is logged in unless a test says so. Returns all calls, in order. */
export function mockApi(routes: Routes = {}): Call[] {
  const all: Routes = { "GET /api/settings/public": SETTINGS, "GET /api/me": 401, ...routes };
  const calls: Call[] = [];
  vi.stubGlobal("fetch", async (request: Request) => {
    const url = new URL(request.url);
    const text = await request.text();
    const call: Call = {
      method: request.method,
      path: url.pathname,
      search: url.search,
      body: text ? JSON.parse(text) : undefined,
    };
    calls.push(call);
    const route = all[`${call.method} ${call.path}`] ?? 404;
    const answer = typeof route === "function" ? route(call) : route;
    const isPair = Array.isArray(answer) && typeof answer[0] === "number";
    const [status, body] = isPair
      ? (answer as [number, unknown])
      : typeof answer === "number"
        ? [answer, { detail: "error" }]
        : [200, answer];
    if (status === 204) return new Response(null, { status });
    return Response.json(body, { status });
  });
  return calls;
}

export function renderApp(path: string) {
  return render(
    <QueryClientProvider client={makeQueryClient({ retry: false })}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
