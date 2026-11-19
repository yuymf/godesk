import { test as base, type BrowserContext, type BrowserContextOptions } from "@playwright/test";

export type NewClient = (options?: BrowserContextOptions) => Promise<BrowserContext>;

/** Own secondary clients like Playwright owns its default context: cleanup is
 * fixture teardown, not part of the gameplay assertion deadline, even on failure. */
export const test = base.extend<{ newClient: NewClient }>({
  newClient: async ({ browser }, use) => {
    const clients: BrowserContext[] = [];
    try {
      await use(async (options) => {
        const client = await browser.newContext(options);
        clients.push(client);
        return client;
      });
    } finally {
      await Promise.all(clients.map((client) => client.close()));
    }
  },
});
