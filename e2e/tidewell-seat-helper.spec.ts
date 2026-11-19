import { expect, test, type Page } from "@playwright/test";
import { claimTidewellSeat } from "./helpers/tidewell-actions";

async function seatMenu(page: Page, closesOnChange: boolean) {
  await page.setContent(`
    <details class="tidewell-menu">
      <summary>Menu</summary>
      <label>Your seat
        <select aria-label="你的席位">
          <option value="">Pick a seat</option>
          <option value="0">Seat 0</option>
          <option value="1">Seat 1</option>
        </select>
      </label>
    </details>
  `);
  if (closesOnChange) {
    await page.locator("select").evaluate((select) => {
      select.addEventListener("change", () => {
        select.closest("details")!.open = false;
      });
    });
  }
}

test("seat helper observes the menu closing after selection", async ({ page }) => {
  await seatMenu(page, true);
  await claimTidewellSeat(page, 1);
  await expect(page.getByLabel("你的席位")).toHaveValue("1");
  await expect(page.locator("details")).not.toHaveAttribute("open");
});

test("seat helper must not repair a menu that the product left open", async ({ page }) => {
  await seatMenu(page, false);
  await expect(claimTidewellSeat(page, 1)).rejects.toThrow(/toHaveCount/);
  await expect(page.locator("details")).toHaveAttribute("open");
});

test("seat helper accepts chrome unmounting after a successful claim", async ({ page }) => {
  await seatMenu(page, false);
  await page.locator("select").evaluate((select) => {
    select.addEventListener("change", () => select.closest("details")!.remove());
  });
  await claimTidewellSeat(page, 1);
  await expect(page.locator("details.tidewell-menu")).toHaveCount(0);
});
