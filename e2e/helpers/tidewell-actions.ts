import { expect, type Locator, type Page } from "@playwright/test";

/** Expand the keyboard/assistive board-target drawer (G3D-13). */
export async function openTidewellBoardTargets(board: Locator): Promise<void> {
  const drawer = board.locator("details.hex-settlement-board-targets");
  // Product only mounts this <details> when the viewer has place_* legal actions
  // (your turn). Wait for mount — not just visibility of the board region.
  // getAttribute auto-waits for mount and is strict about uniqueness. Avoid a
  // second renderer round-trip just to count the same drawer before reading it.
  if ((await drawer.getAttribute("open", { timeout: 60_000 })) !== null) return;
  await drawer.locator("summary").click();
  // Controlled <details open>: wait until React commits open so clipped buttons re-enter a11y.
  await expect(drawer).toHaveAttribute("open", "", { timeout: 10_000 });
}

export async function clickTidewellBoardAction(
  board: Locator,
  name: RegExp,
): Promise<void> {
  await openTidewellBoardTargets(board);
  const button = board.getByRole("button", { name }).first();
  await expect(button).toBeVisible({ timeout: 20_000 });
  await button.click();
}

/** Claim a Tidewell seat (select lives in the top-bar ⚙ menu after 2h3). */
export async function claimTidewellSeat(page: Page, seat: string | number): Promise<void> {
  const select = page.getByLabel("你的席位");
  await expect(select).toHaveCount(1, { timeout: 30_000 });
  const menu = page.locator("details.tidewell-menu");
  if ((await menu.count()) > 0) {
    if ((await menu.getAttribute("open")) === null) {
      await menu.locator("summary").click();
      await expect(menu).toHaveAttribute("open", "", { timeout: 5_000 });
    }
  }
  await expect(select).toBeVisible({ timeout: 10_000 });
  await select.selectOption(String(seat));
  // Observe the product's close-on-change behavior instead of repairing its DOM.
  // A multi-command expect.poll predicate can exhaust its entire 5s budget on
  // software WebGL even when the first count already reports no open menus.
  // Some board shells remove guest chrome entirely once a seat is claimed.
  await expect(page.locator("details.tidewell-menu[open]")).toHaveCount(0, { timeout: 5_000 });
}
