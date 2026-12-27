// The minimum of `process` that Prisma and the app read. No variables: nothing to hide.
export const env: Record<string, string | undefined> = { NODE_ENV: "production" };
export const versions = {};
export const platform = "browser";
export const cwd = () => "/";
export const nextTick = (task: (...args: unknown[]) => void, ...args: unknown[]) =>
  queueMicrotask(() => task(...args));
const process = { env, versions, platform, cwd, nextTick, version: "" };
export default process;
