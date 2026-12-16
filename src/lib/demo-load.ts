export type DemoDataModule = typeof import("./demo-data");
export type DemoAuthModule = typeof import("./demo-auth");

/**
 * The only way app code reaches the demo store. In a REST build `__DOLANCER_DEMO__` is literal `false`,
 * so the bundler removes the import and emits zero demo chunks.
 */
export function loadDemoData(): Promise<DemoDataModule> {
  if (!__DOLANCER_DEMO__) {
    return Promise.reject(new Error("Dolancer: the demo store is not part of this build."));
  }
  return import("./demo-data");
}

export function loadDemoAuth(): Promise<DemoAuthModule> {
  if (!__DOLANCER_DEMO__) {
    return Promise.reject(new Error("Dolancer: demo auth is not part of this build."));
  }
  return import("./demo-auth");
}
